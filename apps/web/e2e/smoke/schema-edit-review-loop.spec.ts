import { randomUUID } from 'node:crypto';
import { bindSchemaFixture, data } from '../fixtures/schema-definition';
import { API_BASE, cleanupProject, createTestBranch, createTestProject } from '../fixtures/api-helpers';
import {
  expectFixedSchemaReview,
  expectSchemaCommit,
  openField,
  saveSchema,
  saveSchemaButton,
  schemaSaveBar,
} from '../fixtures/schema-review';
import { expect, test } from '../fixtures/test';

test('edit → Save → one commit → edit again, with a review in between and required fields at the end', async ({ page, request }, testInfo) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Schema loop ${randomUUID().slice(0, 8)}`);
  // The branch's own draft, so the page and the Workspace work on the same one.
  const workspaceId = 'workspace_branch:main';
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
    await expect((await openField(page, 'item/title')).type).toHaveValue('string');
    await expect(page.getByRole('main', { name: 'Schema editor' }).getByText('Draft', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('saved-draft-editable.png'), fullPage: true });

    const editAgain = async () => {
      await page.getByRole('link', { name: 'Edit schema', exact: true }).click();
      await expect(page.getByRole('main', { name: 'Schema editor' })).toBeVisible();
    };
    // One Save keeps the last edit, applies it and makes one commit, also without content.
    await openField(page, 'item/title');
    await page.getByLabel('Type item/title', { exact: true }).selectOption('number');
    await expect(schemaSaveBar(page)).toContainText('change');
    await page.screenshot({ path: testInfo.outputPath('one-save.png'), animations: 'disabled' });
    const first = await saveSchema(page);
    const committed = await data(await request.get(`${endpoint}/authoring`));
    expect(committed.basis.refHead).toBe(first.review_snapshot.objects.commit.digest);
    expect(committed.hasChanges).toBe(false);
    expect(committed.current).toEqual({});
    expect(committed.currentSchema.definition.nodes.item.slots.title.type).toBe('number');
    await editAgain();
    await expect((await openField(page, 'item/title')).type).toHaveValue('number');

    // Save later keeps the edit in the draft. Nothing is committed, and a reload finds it again.
    await page.getByLabel('Type item/title', { exact: true }).selectOption('string');
    await schemaSaveBar(page).getByRole('button', { name: 'Save later', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Edit schema', exact: true })).toBeVisible();
    expect((await data(await request.get(`${endpoint}/authoring`))).basis.refHead).toBe(committed.basis.refHead);
    await editAgain();
    await page.reload();
    await expect((await openField(page, 'item/title')).type).toHaveValue('string');
    const proposedHash = (await data(await request.get(`${API_BASE}/projects/${projectId}/schema-studio/edit-candidates/${workspaceId}`))).authoringDraft.resultSchemaHash.replace('sha256:', '').slice(0, 7);
    expect(proposedHash).toMatch(/^[a-f0-9]{7}$/);

    // The waiting change can also go through a review, which starts in the Workspace.
    await page.getByRole('link', { name: 'Workspace', exact: true }).click();
    await page.getByRole('button', { name: 'Draft', exact: true }).click();
    await expect(page.getByText('A separate Schema edit is waiting.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Preview Schema update', exact: true }).click();
    const waiting = page.getByRole('dialog', { name: 'Check your schema changes', exact: true });
    await expect(waiting).toContainText('Number');
    await expect(waiting).toContainText('Text');
    await waiting.getByRole('button', { name: 'Continue to review', exact: true }).click();
    const review = page.getByRole('link', { name: 'Open in Reviews', exact: true });
    await page.goto((await review.getAttribute('href'))!);
    await expectFixedSchemaReview(page);
    await page.getByText('Version details', { exact: true }).click();
    const versions = page.getByRole('region', { name: 'Workspace Review' });
    await expect(versions.locator('dd').filter({ hasText: proposedHash })).toBeVisible();
    await page.getByRole('navigation', { name: 'Review subject' }).getByRole('button', { name: 'Schema', exact: true }).click();
    const typeChange = page.getByRole('table', { name: 'Schema field changes' }).getByRole('row').filter({
      has: page.getByRole('button', { name: 'Inspect nodes/item/slots/title/type', exact: true }),
    });
    await expect(typeChange.getByRole('cell', { name: 'number', exact: true })).toBeVisible();
    await expect(typeChange.getByRole('cell', { name: 'string', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('schema-review.png'), fullPage: true });
    await expect(page.getByRole('button', { name: 'Commit', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Commit', exact: true }).click();
    await expect(page.getByRole('link', { name: 'View in History' })).toBeVisible();
    await page.getByRole('link', { name: 'Schema', exact: true }).click();
    await editAgain();
    await expect(schemaSaveBar(page).getByRole('button', { name: 'Close', exact: true })).toBeVisible();

    // Once real content exists, new required nodes and slots must be repaired.
    const contentDraft = await data(await request.get(`${endpoint}/authoring`));
    await data(await request.post(`${endpoint}/authoring/actions`, { data: {
      request_id: randomUUID(), expected_workspace_revision: contentDraft.workspaceRevision,
      expected_revision: contentDraft.compositionRevision, expected_ref_head: contentDraft.basis.refHead,
      operations: [{ set: { path: 'candidate', value: { existing: { note: 'Existing business content' } } } }],
    } }));
    await page.reload();
    // Required content is explicit: create the missing node, then enter its title.
    await openField(page, 'item');
    await page.getByLabel('Required item', { exact: true }).check();
    await openField(page, 'item/title');
    await page.getByLabel('Required item/title', { exact: true }).check();
    await expect(saveSchemaButton(page)).toBeEnabled();
    await saveSchemaButton(page).click();
    const repair = page.getByRole('region', { name: 'Update your content', exact: true });
    await expect(repair).toBeVisible();
    await expect(repair).toContainText('1 check needs attention');
    await expect(repair).not.toContainText('Only the Schema binding will be updated');
    await page.screenshot({ path:testInfo.outputPath('adoption-repair.png'),animations:'disabled' });
    const save = repair.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeDisabled();
    await repair.getByRole('button', { name: 'Add node item', exact: true }).click();
    await repair.getByRole('button', { name: 'Preview changes' }).click();
    const values = repair.getByRole('region', { name: 'Values to settle', exact: true });
    await expect(values).toContainText('to settle');
    await values.getByLabel('New value for Item › Title', { exact: true }).fill('User supplied title');
    await expect(values).toContainText('All settled');
    await repair.getByRole('button', { name: 'Preview changes' }).click();
    await expect(save).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('required-content-repair.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('required-content-mobile.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expectSchemaCommit(page, () => save.click());
    await expect(repair).toBeHidden();

    // A new rule that an old value breaks: the value gets its own row, and one press saves both.
    await editAgain();
    await openField(page, 'item/title');
    await page.getByRole('combobox', { name: 'Add rule', exact: true }).selectOption('maxLength');
    await page.getByLabel('Most characters for slot item/title', { exact: true }).fill('8');
    await expect(saveSchemaButton(page)).toBeEnabled();
    await saveSchemaButton(page).click();
    await expect(values).toContainText('User supplied title');
    await values.getByLabel('New value for Item › Title', { exact: true }).fill('A longer title');
    await save.click();
    await expect(values.getByRole('alert')).toContainText('8');
    await expect(save).toBeDisabled();
    await values.getByLabel('New value for Item › Title', { exact: true }).fill('Title');
    await page.screenshot({ path: testInfo.outputPath('one-value.png'), animations: 'disabled' });
    await expectSchemaCommit(page, () => save.click());
    const final = await data(await request.get(`${endpoint}/authoring`));
    expect(final.hasChanges).toBe(false);
    expect(final.current).toEqual({ candidate: { existing: { note: 'Existing business content' }, item: { title: 'Title' } } });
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
    await expect((await openField(page, 'activation')).required).toBeChecked();
    const adopt = saveSchemaButton(page);
    await expect(adopt).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('schema-adopt-save-entry.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(adopt).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('schema-adopt-save-mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await saveSchema(page);
    await expect(page.locator('[title="activation"]')).toBeVisible();
    await page.getByRole('link', { name: 'Edit schema', exact: true }).click();
    await expect(page.getByRole('main', { name: 'Schema editor' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('main', { name: 'Schema editor' })).toBeVisible();
    for (const node of ['activation', 'checks', 'contract', 'instructions', 'manifest', 'workflows'])
      await expect((await openField(page, node)).required).toBeChecked();
    const final = await data(await request.get(`${endpoint}/authoring`));
    expect(final.current).toEqual({});
    expect(final.hasChanges).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('initial-skill-committed-editable.png'), fullPage: true });
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});

test('a rule that a pull request brought to main is not undone by the next edit', async ({ page, request }) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Schema merge ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'workspace_branch:main';
  const schemas = (branch: string) => `/project/${projectId}?tab=schemas&branch=${branch}`;
  const edit = page.getByRole('link', { name: 'Edit schema', exact: true });
  const length = page.getByLabel('Most characters for slot item/title', { exact: true });
  const commitOf = (saved: Awaited<ReturnType<typeof saveSchema>>) =>
    saved.review_snapshot.objects.commit.digest as string;
  try {
    const { endpoint } = await bindSchemaFixture(request, projectId, workspaceId, {
      nodes: { item: { slots: { title: { type: 'string', maxLength: 80 } } } },
    });
    const draft = await data(await request.get(`${endpoint}/authoring`));
    await data(await request.post(`${endpoint}/authoring/actions`, { data: {
      request_id: randomUUID(), expected_ref_head: null,
      expected_workspace_revision: draft.workspaceRevision, expected_revision: draft.compositionRevision,
      operations: [{ set: { path: 'candidate/item', value: { title: 'Kyoto' } } }],
    } }));
    // A project without a commit has nothing to read yet, so its page opens for editing.
    await page.goto(`${schemas('main')}&schemaView=studio&workspace=${workspaceId}`);
    const target = commitOf(await saveSchema(page));

    await createTestBranch(request, projectId, 'short-title', { parentBranch: 'main' });
    await page.goto(schemas('short-title'));
    await edit.click();
    await openField(page, 'item/title');
    await length.fill('20');
    await length.blur();
    const source = commitOf(await saveSchema(page));

    const pulls = `${API_BASE}/projects/${projectId}/pull-requests`;
    const heads = { expected_source_commit_id: source, expected_target_commit_id: target };
    const pull = await data(await request.post(pulls, { data: {
      source_branch: 'short-title', target_branch: 'main', title: 'Shorter title', ...heads,
    } }));
    await data(await request.post(`${pulls}/${pull.number}/checks/rerun`));
    await data(await request.post(`${pulls}/${pull.number}/merge`, { data: { strategy: 'deterministic_merge', ...heads } }));

    await page.goto(schemas('main'));
    await expect(page.getByText('Up to 20 characters', { exact: false })).toBeVisible();
    await expect(page.getByText('schema changes that are not saved yet')).toHaveCount(0);
    await edit.click();
    await openField(page, 'item/title');
    await expect(length).toHaveValue('20');
    await expect(schemaSaveBar(page)).toContainText('Pick anything to change it.');
  } finally {
    await cleanupProject(request, projectId);
  }
});
