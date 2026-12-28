import { randomUUID } from 'node:crypto';
import { bindSchemaFixture, data } from '../fixtures/schema-definition';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { confirmAdoption, expectFixedSchemaReview } from '../fixtures/schema-review';
import { expect, test } from '../fixtures/test';

test('saved snapshot → edit → Review → commit → edit again, including empty content and required fields', async ({ page, request }, testInfo) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Schema loop ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'schema-loop';
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    // API setup reproduces a saved snapshot without studioSources. All subsequent
    // edits, content repair, reviews and commits use the actual browser controls.
    const { endpoint } = await bindSchemaFixture(request, projectId, workspaceId, {
      nodes: { item: { slots: { title: { type: 'string' } } } },
    });
    const bound = (await data(await request.get(endpoint))).workspace;
    expect(bound.schemaBindings[0].studioSources).toBeUndefined();
    expect(bound.baseCommitHash).toBeNull();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/project/${projectId}?tab=schemas&schemaView=studio&workspace=${workspaceId}&branch=main`);
    await expect(page.getByLabel('Type item/title', { exact: true })).toHaveValue('string');
    await expect(page.getByText('Draft · not committed', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('saved-draft-editable.png'), fullPage: true });

    const commit = async () => {
      await expect(page.getByRole('button', { name: 'Approve and commit', exact: true })).toBeEnabled();
      const response = page.waitForResponse((response) => response.url().endsWith(`/workspaces/${workspaceId}/transition/decide`) && response.request().method() === 'POST');
      await page.getByRole('button', { name: 'Approve and commit', exact: true }).click();
      const result = await data(await response);
      expect(result.commit.schema).toBe('t3x/commit/v2');
      await expect(page.getByRole('link', { name: 'View in History' })).toBeVisible();
      await page.getByRole('link', { name: 'Schema', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Schema version' })).toBeVisible();
      await expect(page.getByText('Read-only', { exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Schema Studio', exact: true })).toHaveCount(0);
      await page.getByRole('link', { name: 'Edit in Studio', exact: true }).click();
      await expect(page.getByText(/^Base commit · /)).toBeVisible();
      await expect(page.getByRole('button', { name: /^(Preview candidate adoption|Review changes)$/ })).toBeDisabled();
    };
    // Dirty Review saves the exact definition and reviews unchanged empty content.
    await page.getByRole('textbox', { name: 'Name item/title', exact: true }).click();
    await page.getByLabel('Type item/title', { exact: true }).selectOption('number');
    await page.getByRole('button', { name: 'Preview candidate adoption', exact: true }).click();
    const confirmation = page.getByRole('region', { name: 'Confirm Schema adoption' });
    await expect(confirmation).toContainText('Candidate r');
    await expect(confirmation).toContainText('item/title · string → number');
    await page.screenshot({ path: testInfo.outputPath('adoption-candidate.png'), animations: 'disabled' });
    const proposedHash = await confirmation.getByRole('region', {name:'Adoption target'}).locator('code[title]').last().innerText();
    expect(proposedHash).toMatch(/^[a-f0-9]{7}$/);
    const before = await data(await request.get(`${endpoint}/authoring`));
    const previous = before.currentSchema;
    expect(previous.definition.nodes.item.slots.title.type).toBe('string');
    await confirmation.getByRole('button', { name: 'Back to schema' }).click();
    await expect(page.getByLabel('Type item/title', { exact: true })).toHaveValue('number');
    const cancelled = await data(await request.get(`${endpoint}/authoring`));
    expect(cancelled.currentSchema).toEqual(previous);
    expect(cancelled.current).toEqual(before.current);
    await page.getByRole('button', { name: 'Preview candidate adoption', exact: true }).click();
    await confirmAdoption(page);
    await expectFixedSchemaReview(page);
    await page.getByText('Version details', { exact: true }).click();
    const versions = page.getByRole('region', { name: 'Workspace Review' });
    await expect(versions).toContainText('Base Schemaunbound');
    await expect(versions.locator('dd').filter({ hasText: proposedHash })).toBeVisible();
    await page.screenshot({ path:testInfo.outputPath('adoption-review.png'),animations:'disabled' });
    await page.getByRole('navigation', { name: 'Review subject' }).getByRole('button', { name: 'Schema', exact: true }).click();
    const typeChange = page.getByRole('table', { name: 'Schema field changes' }).getByRole('row').filter({
      has: page.getByRole('button', { name: 'Inspect nodes/item/slots/title/type', exact: true }),
    });
    const marker = typeChange.getByRole('cell', { name: 'Added', exact: true });
    await expect(marker).toBeVisible();
    await expect(marker).toHaveText('+ Added');
    await expect(marker.locator('[aria-hidden=true]')).toHaveText('+');
    await expect(typeChange.getByRole('cell', { name: 'Not present', exact: true })).toBeVisible();
    await expect(typeChange.getByRole('cell', { name: 'number', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Schema review', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('empty-content-review.png'), fullPage: true });
    await commit();
    await expect(page.getByLabel('Type item/title', { exact: true })).toHaveValue('number');

    // Save without committing, then reload and keep editing the saved definition.
    await page.getByRole('textbox', { name: 'Name item/title', exact: true }).click();
    await page.getByLabel('Type item/title', { exact: true }).selectOption('string');
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Type item/title', { exact: true })).toHaveValue('string');
    await page.getByRole('button', { name: 'Preview candidate adoption', exact: true }).click();
    await confirmAdoption(page);
    await expectFixedSchemaReview(page);
    await page.getByText('Version details', { exact: true }).click();
    await expect(versions.locator('dt:text-is("Base Schema") + dd')).toContainText(proposedHash);
    await page.screenshot({ path:testInfo.outputPath('adoption-next-review.png'),animations:'disabled' });
    await commit();

    // Once real content exists, new required nodes and slots must be repaired.
    const contentDraft = await data(await request.get(`${endpoint}/authoring`));
    await data(await request.post(`${endpoint}/authoring/actions`, { data: {
      request_id: randomUUID(), expected_workspace_revision: contentDraft.workspaceRevision,
      expected_revision: contentDraft.compositionRevision, expected_ref_head: contentDraft.basis.refHead,
      operations: [{ set: { path: 'candidate', value: { existing: { note: 'Existing business content' } } } }],
    } }));
    await page.reload();
    // Required content is explicit: create the missing node, then enter its title.
    await page.getByRole('textbox', { name: 'Name item', exact: true }).click();
    await page.getByLabel('Required item', { exact: true }).check();
    await page.getByRole('textbox', { name: 'Name item/title', exact: true }).click();
    await page.getByLabel('Required item/title', { exact: true }).check();
    await page.getByRole('button', { name: 'Preview candidate adoption', exact: true }).click();
    const repair = page.getByRole('region', { name: 'Update content for this schema', exact: true });
    await expect(repair).toBeVisible();
    await expect(repair).toContainText('1 check needs attention');
    await expect(repair).not.toContainText('Only the Schema binding will be updated');
    await page.screenshot({ path:testInfo.outputPath('adoption-repair.png'),animations:'disabled' });
    await expect(repair.getByRole('button', { name: 'Apply changes and review', exact: true })).toBeDisabled();
    await repair.getByRole('button', { name: 'Add node item', exact: true }).click();
    await repair.getByRole('button', { name: 'Preview changes' }).click();
    await repair.getByRole('button', { name: 'Fill item/title', exact: true }).click();
    await repair.getByLabel('Value for item/title', { exact: true }).fill('User supplied title');
    await repair.getByRole('button', { name: 'Preview changes' }).click();
    await expect(repair.getByRole('button', { name: 'Apply changes and review', exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('required-content-repair.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('required-content-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await repair.getByRole('button', { name: 'Apply changes and review', exact: true }).click();
    await expect(repair).toBeHidden();
    await expectFixedSchemaReview(page);
    await commit();
    const final = await data(await request.get(`${endpoint}/authoring`));
    expect(final.hasChanges).toBe(false);
    expect(final.current).toEqual({ candidate: { existing: { note: 'Existing business content' }, item: { title: 'User supplied title' } } });
    expect(final.currentSchema.definition.nodes.item.requiredSlots).toEqual(['title']);
    expect(final.currentSchema.definition.nodes.item.required).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});


test('new empty project adopts the unmodified Skill Schema, commits, and stays editable', async ({ page, request }, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Initial Skill ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'initial-skill';
  const endpoint = `${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await data(await request.patch(endpoint, { data: { workspace: {
      id: workspaceId, projectId, title: 'Initial Skill', targetBranch: 'main', status: 'draft',
      summary: '', updatedAt: new Date().toISOString(), baseCommitHash: null, sourceBundle: [],
      schemaBindings: [], schemaCandidate: { summary: '', fields: [] },
      schemaReview: { verdict: 'ready', summary: '', gaps: [] },
      yopsDraft: { id: 'initial-skill-draft', operations: [] }, outputTargets: [],
    } } }));
    const candidate = await data(await request.post(`${API_BASE}/projects/${projectId}/schema-studio/candidates`, {
      data: { canonicalName: 't3x/skill-core', version: '1.0.0' },
    }));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/project/${projectId}?tab=schemas&schemaView=studio&workspace=${workspaceId}&branch=main&candidate=${candidate.id}`);
    await expect(page.getByLabel('Required activation', { exact: true })).toBeChecked();
    const adopt = page.getByRole('button', { name: 'Preview candidate adoption', exact: true });
    await expect(adopt).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('schema-adopt-review-entry.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(adopt).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('schema-adopt-review-mobile.png'), animations: 'disabled' });
    await adopt.click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole('region', { name: 'Confirm Schema adoption' })).toContainText('t3x/skill-core');
    await page.screenshot({ path:testInfo.outputPath('adoption-sources.png'),animations:'disabled' });
    await confirmAdoption(page);
    await expectFixedSchemaReview(page);
    await page.locator('summary').getByText('Checks', { exact: true }).click();
    const applicability = page.getByRole('listitem', { name: 'Content validation: Not applicable', exact: true });
    await expect(applicability).toBeVisible();
    await expect(applicability.getByText('Content validation does not apply because no business content is being submitted. Required fields apply when content is added.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve and commit', exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('initial-skill-review.png'), fullPage: true });
    const response = page.waitForResponse(response => response.url().endsWith(`/workspaces/${workspaceId}/transition/decide`) && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Approve and commit', exact: true }).click();
    expect((await data(await response)).commit.schema).toBe('t3x/commit/v2');
    await expect(page.getByRole('link', { name: 'View in History' })).toBeVisible();
    await page.getByRole('link', { name: 'Schema', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Schema version' })).toBeVisible();
    await expect(page.getByText('Read-only', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Schema Studio', exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: 'Edit in Studio', exact: true }).click();
    await expect(page.getByText(/^Base commit · /)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/^Base commit · /)).toBeVisible();
    for (const node of ['activation', 'checks', 'contract', 'instructions', 'manifest', 'workflows'])
      await expect(page.getByLabel(`Required ${node}`, { exact: true })).toBeChecked();
    const final = await data(await request.get(`${endpoint}/authoring`));
    expect(final.current).toEqual({});
    expect(final.hasChanges).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('initial-skill-committed-editable.png'), fullPage: true });
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});
