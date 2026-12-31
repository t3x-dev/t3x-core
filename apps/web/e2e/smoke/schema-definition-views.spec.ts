import { randomUUID } from 'node:crypto';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { bindSchemaFixture, data } from '../fixtures/schema-definition';
import { openField, saveSchemaButton, schemaMenu } from '../fixtures/schema-review';
import { expect, test } from '../fixtures/test';

const definition = {
  nodes: {
    tasks: { repeated: true, slots: { title: { type: 'string', minLength: 1 }, owner: { type: 'string' } } },
    project: { slots: { name: { type: 'string' } } },
  },
  relationTypes: {
    depends_on: { from: 'tasks/*', to: 'tasks/*', acyclic: true, description: 'Wait for the other task before starting.' },
    belongs_to: { from: 'tasks/*', to: 'project', acyclic: false },
  },
  rules: [
    { id: 'task_project', kind: 'required_relation', relationType: 'belongs_to', from: 'tasks/*', to: 'project' },
    { id: 'check_owner', description: 'When tasks/title is filled in, review tasks/owner.' },
  ],
};

test('read a draft relationship, edit and resume its candidate without changing the adopted definition', async ({ page, request }, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Schema views ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'schema-views';
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const { endpoint } = await bindSchemaFixture(request, projectId, workspaceId, definition);
    const authoring = async () => data(await request.get(`${endpoint}/authoring`));
    const original = await authoring();
    const repo = (await data(await request.get(`${API_BASE}/projects/${projectId}`))).canonical_path;
    const query = new URLSearchParams({
      workspace: workspaceId, schemaRevision: String(original.workspaceRevision),
      schemaHash: original.currentSchema.schemaHash, schemaTab: 'relations',
    });
    const capture = (name: string) => page.screenshot({ animations: 'disabled', path: testInfo.outputPath(`${name}.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${repo}/branches/main/schemas?${query}`);
    const relations = page.getByRole('region', { name: 'Relationship types' });
    const type = relations.getByText('depends_on', { exact: true });
    await type.click();
    await expect(relations.getByText('Wait for the other task before starting.')).toBeVisible();
    await expect(relations.getByRole('combobox')).toHaveCount(0);
    await capture('rel-read');
    await page.getByRole('link', { name: 'Edit schema' }).click();
    const cycles = relations.getByLabel('acyclic for relation depends_on');
    await expect(relations.getByText('belongs_to', { exact: true })).toBeVisible();
    // Pressing the relation shows what it says. Only Edit shows the inputs.
    const editRelation = async () => {
      await expect(relations.getByRole('button', { name: 'Add relation' })).toBeEnabled();
      await type.click();
      await expect(relations.getByRole('combobox')).toHaveCount(0);
      await relations.getByRole('button', { name: 'Edit relation depends_on' }).click();
    };
    await editRelation();
    await expect(cycles).toHaveValue('true');
    await capture('rel-edit');
    const saving = page.waitForResponse((res) => res.url().endsWith(`/edit-candidates/${workspaceId}`) && res.request().method() === 'PUT');
    await cycles.selectOption('false');
    await page.getByRole('tab', { name: 'Fields' }).click();
    const saved = await data(await saving);
    expect(saved.candidate.revision).toBeGreaterThan(0);
    await page.getByRole('tab', { name: 'Relations' }).click();
    await expect(cycles).toHaveValue('false');
    await page.reload();
    await expect(type).toBeVisible();
    await editRelation();
    await expect(cycles).toHaveValue('false');
    await capture('rel-recovered');
    const after = await authoring();
    expect(after.currentSchema).toEqual(original.currentSchema);
    expect(after.current).toEqual(original.current);
    expect(after.workspaceRevision).toBe(saved.workspaceRevision);
    expect(after.workspaceRevision).toBeGreaterThan(original.workspaceRevision);
    await schemaMenu(page, 'Read-only view');
    await expect(page).toHaveURL(new RegExp('schemaRevision=' + after.workspaceRevision + '(&|$)'));
    await expect(page.getByRole('link', { name: 'Edit schema' })).toBeVisible();
    await expect(relations.getByText('belongs_to', { exact: true })).toBeVisible();
    await expect(relations.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByText('Newer changes are in the editor')).toBeVisible();
    await capture('rel-returned');
    await schemaMenu(page, 'Compare changes');
    const comparison = page.getByRole('region', { name: 'Schema comparison' });
    const cyclesChange = comparison.getByRole('listitem').filter({ hasText: 'acyclic' });
    await expect(cyclesChange).toContainText('true');
    await expect(cyclesChange).toContainText('false');
    await capture('changes-relationship');
    await comparison.getByRole('button', { name: 'Affected content' }).click();
    await expect(comparison.getByRole('region', { name: 'Draft assessment' })).toBeVisible();
    await capture('changes-relation-impact');
    await schemaMenu(page, 'History');
    const pending = page.getByRole('region', { name: 'Draft', exact: true });
    await expect(pending.getByText('Saved changes', { exact: true })).toBeVisible();
    const resume = pending.getByRole('link', { name: 'Continue editing' });
    await expect(resume).toBeVisible();
    await capture('versions-resume');
    await resume.click();
    await expect(page.getByRole('tab', { name: 'Fields', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Relations' }).click();
    await editRelation();
    await expect(cycles).toHaveValue('false');
    await schemaMenu(page, 'History');
    await expect(pending.getByRole('button', { name: 'Edit fields' })).toBeVisible();
    await capture('versions-studio');
    await pending.getByRole('button', { name: 'Edit fields' }).click();
    await expect(page.getByRole('tab', { name: 'Fields' })).toHaveAttribute('aria-selected', 'true');
    const resumed = await authoring();
    expect(resumed.workspaceRevision).toBe(after.workspaceRevision);
    expect(resumed.currentSchema).toEqual(original.currentSchema);
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});

test('trace a guideline to its fields, save a candidate rule and resume it', async ({ page, request }, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Schema views ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'schema-views';
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const { endpoint } = await bindSchemaFixture(request, projectId, workspaceId, definition);
    const authoring = async () => data(await request.get(`${endpoint}/authoring`));
    const original = await authoring();
    const repo = (await data(await request.get(`${API_BASE}/projects/${projectId}`))).canonical_path;
    const query = new URLSearchParams({
      workspace: workspaceId, schemaRevision: String(original.workspaceRevision),
      schemaHash: original.currentSchema.schemaHash, schemaTab: 'rules',
    });
    const capture = (name: string) => page.screenshot({ animations: 'disabled', path: testInfo.outputPath(`${name}.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${repo}/branches/main/schemas?${query}`);
    const shared = page.getByRole('region', { name: 'Shared rules' });
    await expect(shared.getByText('Across all matching items, require at least one belongs_to connection from tasks/* to project.')).toBeVisible();
    await expect(shared.getByText('Guideline', { exact: true })).toBeVisible();
    await capture('rules-reader');
    await shared.getByText('check_owner').click();
    await shared.getByRole('button', { name: 'Open tasks/owner in the fields' }).click();
    await expect(page.getByRole('treeitem', { selected: true })).toContainText('owner');
    await page.getByRole('button', { name: 'View related rules' }).click();
    await expect(shared.getByText('check_owner')).toBeVisible();
    await expect(shared.getByText('task_project')).toHaveCount(0);
    await capture('rules-field');
    await page.getByRole('link', { name: 'Edit schema' }).click();
    await page.getByRole('button', { name: 'Show all rules' }).click();
    await shared.getByText('task_project').click();
    await shared.getByRole('button', { name: 'Edit rule task_project' }).click();
    await expect(page.getByLabel('From node for rule task_project')).toHaveValue('tasks/*');
    await capture('rules-connection');
    await shared.getByText('check_owner').click();
    await shared.getByRole('button', { name: 'Edit rule check_owner' }).click();
    await expect(page.getByLabel('Description for rule check_owner')).toBeVisible();
    await capture('rules-guideline');
    const saving = page.waitForResponse((res) => res.url().endsWith(`/edit-candidates/${workspaceId}`) && res.request().method() === 'PUT');
    const additional = 'Confirm tasks/title with tasks/owner.';
    await page.getByLabel('Description for rule check_owner').fill(additional);
    await shared.getByRole('button', { name: 'Done editing rule check_owner' }).click();
    await shared.getByRole('button', { name: 'Open tasks/title in the fields' }).click();
    await openField(page, 'tasks/title');
    await expect(page.getByLabel('Fewest characters for slot tasks/title', { exact: true })).toHaveValue('1');
    await capture('rules-in-structure');
    const saved = await data(await saving);
    expect(saved.candidate.revision).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'View related rules' }).click();
    await expect(shared.getByText(additional, { exact: true }).first()).toBeVisible();
    await page.reload();
    await expect(shared.getByText(additional, { exact: true }).first()).toBeVisible();
    await capture('rules-saved');
    const after = await authoring();
    expect(after.currentSchema).toEqual(original.currentSchema);
    expect(after.current).toEqual(original.current);
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});

test('count stored values separately from the paths that need a new required field', async ({ page, request }, testInfo) => {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const { projectId } = await createTestProject(request, `Schema impact ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'schema-impact';
  try {
    const { endpoint } = await bindSchemaFixture(request, projectId, workspaceId, {
      nodes: { tasks: { repeated: true, slots: { title: { type: 'string' }, owner: { type: 'string' } } } },
    });
    const draft = async () => data(await request.get(`${endpoint}/authoring`));
    const base = await draft();
    await data(await request.post(`${endpoint}/authoring/actions`, { data: {
      request_id: randomUUID(), expected_workspace_revision: base.workspaceRevision,
      expected_revision: base.compositionRevision, expected_ref_head: base.basis.refHead,
      operations: [{ set: { path: 'candidate', value: {
        tasks: { first: { title: 'First', owner: 'Tina' }, second: { title: 'Second' } },
      } } }],
    } }));
    const initial = await draft();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/project/${projectId}?tab=schemas&schemaView=studio&workspace=${workspaceId}&branch=main`);
    await openField(page, 'tasks/owner');
    const saving = page.waitForResponse((res) => res.url().endsWith(`/edit-candidates/${workspaceId}`) && res.request().method() === 'PUT');
    await page.getByLabel('Required tasks/owner', { exact: true }).check();
    await data(await saving);
    await schemaMenu(page, 'Compare changes');
    const comparison = page.getByRole('region', { name: 'Schema comparison' });
    await comparison.getByRole('button', { name: 'Affected content' }).click();
    const assessment = comparison.getByRole('region', { name: 'Draft assessment' });
    await expect(assessment).toBeVisible();
    await expect(assessment.getByText('Values in changed fields · 1', { exact: true })).toBeVisible();
    await page.screenshot({ path:testInfo.outputPath('adoption-impact.png'), animations:'disabled' });
    await expect(assessment).toContainText('second');
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('changes-usage.png') });
    const parent = assessment.getByRole('link', { name: 'View containing section · candidate/tasks/second' });
    await expect(parent).toBeVisible();
    const existing = assessment.getByRole('link', { name: 'View in Workspace · candidate/tasks/first/owner' });
    await expect(existing).toBeVisible();
    await existing.click();
    const selected = page.getByRole('region', { name: 'Selected field' });
    await expect(selected).toContainText('candidate/tasks/first/owner');
    await expect(selected).toContainText('Tina');
    await page.screenshot({ path: testInfo.outputPath('adoption-value.png'), animations: 'disabled' });
    await page.getByRole('link', { name: 'Back to Schema' }).click();
    const preview = saveSchemaButton(page);
    await expect(assessment).toBeVisible();
    await expect(preview).toBeEnabled();
    await parent.click();
    await expect(selected).toContainText('candidate/tasks/second');
    await page.screenshot({ path: testInfo.outputPath('adoption-containing.png'), animations: 'disabled' });
    await page.getByRole('link', { name: 'Back to Schema' }).click();
    await expect(assessment).toBeVisible();
    await expect(preview).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('adoption-return.png'), animations: 'disabled' });
    const current = await draft();
    expect(current.currentSchema).toEqual(initial.currentSchema);
    expect(current.current).toEqual(initial.current);
    await schemaMenu(page, 'Read-only view');
    await comparison.getByRole('button',{ name:'Affected content' }).click();
    await existing.click();
    await expect(selected).toContainText('candidate/tasks/first/owner');
    await page.getByRole('link',{name:'Back to Schema'}).click();
    await expect(assessment).toBeVisible();
    await expect(page.getByRole('link',{ name: 'Edit schema' })).toBeVisible();
    await expect(preview).toHaveCount(0);
    await page.screenshot({ path:testInfo.outputPath('adoption-reader.png'),animations:'disabled' });
  } finally {
    await cleanupProject(request, projectId);
  }
});
