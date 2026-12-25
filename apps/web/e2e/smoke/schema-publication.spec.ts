import { randomUUID } from 'node:crypto';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { bindSchemaFixture, data } from '../fixtures/schema-definition';
import { expect, test } from '../fixtures/test';

test('publish only the checked definition from Versions, leaving private draft values and binding untouched', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const id = randomUUID().slice(0, 8);
  const { projectId } = await createTestProject(request, `Schema release ${id}`);
  const workspaceId = 'schema-publication';
  const name = `planning-${id}/tasks`;
  const privateValue = 'Private customer ' + id;
  const shot = (name: string) =>
    page.screenshot({
      path: testInfo.outputPath('publish-' + name + '.png'),
      animations: 'disabled',
    });
  try {
    const { endpoint, studio } = await bindSchemaFixture(request, projectId, workspaceId, {
      nodes: {
        tasks: { repeated: true, slots: { title: { type: 'string' }, owner: { type: 'string' } } },
      },
    });
    const draft = async () => data(await request.get(`${endpoint}/authoring`));
    const base = await draft();
    await data(
      await request.post(`${endpoint}/authoring/actions`, {
        data: {
          request_id: randomUUID(),
          expected_workspace_revision: base.workspaceRevision,
          expected_revision: base.compositionRevision,
          expected_ref_head: base.basis.refHead,
          operations: [
            {
              set: {
                path: 'candidate',
                value: { tasks: { first: { title: 'First', owner: privateValue } } },
              },
            },
          ],
        },
      })
    );
    // A saved candidate composed from exact sources. Publishing must not adopt it.
    const { id: sourceId } = await data(
      await request.post(`${studio}/candidates`, {
        data: { canonicalName: 't3x/prd-core', version: '1.1.0' },
      })
    );
    const { id: moduleId } = await data(
      await request.post(`${studio}/candidates`, {
        data: { canonicalName: 't3x/prd-system-architecture', version: '1.0.0' },
      })
    );
    const candidateIds = [sourceId, moduleId];
    const selected = await data(
      await request.post(`${studio}/preview`, { data: { candidateIds, workspaceId } })
    );
    const saved = await data(
      await request.put(`${studio}/edit-candidates/${workspaceId}`, {
        data: {
          workspaceId,
          candidateIds,
          rebase: true,
          ifRevision: 1,
          retryKey: randomUUID(),
          intent: 'Private planning ' + id,
          origin: 'studio',
          localContribution: {},
          baseSchemaHash: selected.schemaHash,
          schemaDefinition: {
            ...selected.schema,
            relationTypes: {},
            rules: [],
            nodes: {
              tasks: {
                repeated: true,
                requiredSlots: ['owner'],
                slots: { title: { type: 'string' }, owner: { type: 'string' } },
              },
            },
          },
        },
      })
    );
    const initial = await draft();
    expect(initial.basis.refHead).toBeNull();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(
      `/project/${projectId}?tab=schemas&schemaView=studio&workspace=${workspaceId}&branch=main`
    );
    await expect(
      page.getByRole('textbox', { name: 'Name tasks/owner', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Preview candidate adoption' })).toBeEnabled();
    await page.getByRole('tab', { name: 'Versions' }).click();
    const candidate = page.getByRole('region', { name: 'Workspace and candidate' });
    await expect(candidate).toContainText('Candidate r' + saved.candidate.revision);
    await expect(
      page.getByText('No versions have been published from this repository.')
    ).toBeVisible();
    await shot('versions');
    const open = candidate.getByRole('button', { name: 'Publish to public catalog…' });
    await open.click();
    const dialog = page.getByRole('dialog', { name: 'Publish schema to public catalog' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Schema identifier', { exact: true })).toHaveValue('');
    await expect(dialog).not.toContainText(projectId);
    const publish = dialog.getByRole('button', { name: 'Publish publicly' });
    await expect(publish).toBeDisabled();
    await shot('draft');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeEnabled();
    await open.click();
    await dialog.getByLabel('Schema identifier', { exact: true }).fill(name);
    await dialog.getByLabel('Display name', { exact: true }).fill('Team tasks');
    await dialog
      .getByLabel('Description', { exact: true })
      .fill('A shared task list for weekly planning.');
    await dialog.getByLabel('Release notes', { exact: true }).fill('Require one owner per task.');
    const previewed = page.waitForResponse((res) =>
      res.url().endsWith(`/publish/${workspaceId}/preview`)
    );
    await dialog.getByRole('button', { name: 'Preview as visitor' }).click();
    const preview = await data(await previewed);
    await expect(dialog.getByRole('region', { name: 'Visitor preview' })).toBeVisible();
    await shot('visitor');
    expect(JSON.stringify(preview)).not.toContain(privateValue);
    expect((await draft()).current).toEqual(initial.current);
    const visitor = dialog.getByRole('region', { name: 'Visitor preview' });
    await visitor.getByRole('searchbox').fill('owner');
    await visitor.getByRole('searchbox').press('Enter');
    await expect(publish).toBeEnabled();
    await shot('field');
    await dialog
      .getByRole('textbox', { name: 'Release notes', exact: true })
      .fill('An owner is required for every task.');
    await expect(publish).toBeDisabled();
    await expect(visitor).toHaveCount(0);
    await shot('changed');
    const again = page.waitForResponse((res) =>
      res.url().endsWith(`/publish/${workspaceId}/preview`)
    );
    await dialog.getByRole('button', { name: 'Preview as visitor' }).click();
    const checked = await data(await again);
    await expect(visitor).toContainText(checked.releaseNotes);
    const published = page.waitForResponse((res) => res.url().endsWith(`/publish/${workspaceId}`));
    await publish.click();
    const receipt = await data(await published);
    expect(receipt.source.hash).toBe(checked.artifactHash);
    await expect(page.getByRole('link', { name: 'View published version' })).toHaveAttribute(
      'href',
      '/explore/schemas/' + name + '/1.0.0'
    );
    await shot('receipt');
    await page.getByRole('button', { name: 'Done' }).click();
    const release = page.getByRole('button', { name: 'View ' + name + ' · 1.0.0' });
    await expect(release).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'View public version ' + name + ' · 1.0.0' })
    ).toBeVisible();
    await shot('versions-after');
    const query = new URLSearchParams({ canonicalName: name, version: '1.0.0' });
    const catalog = await data(await request.get(`${API_BASE}/explore/schema-release?${query}`));
    expect(catalog.artifactHash).toBe(checked.artifactHash);
    expect(catalog.manifest.schema).toEqual(checked.definition);
    for (const value of [
      privateValue,
      'Private planning ' + id,
      workspaceId,
      saved.candidate.candidateId,
    ]) {
      expect(JSON.stringify(catalog)).not.toContain(value);
    }
    const after = await draft();
    expect(after.basis).toEqual(initial.basis);
    expect(after.current).toEqual(initial.current);
    expect(after.currentSchema).toEqual(initial.currentSchema);
    expect(after.workspaceRevision).toBe(initial.workspaceRevision);
    await page.getByRole('link', { name: 'Read definition' }).click();
    await page.getByRole('tab', { name: 'Versions' }).click();
    await expect(release).toBeVisible();
    await expect(open).toBeEnabled();
    await shot('reader');
    await open.click();
    await expect(dialog).toContainText('Schema candidate r' + saved.candidate.revision);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('link', { name: 'Schema library' }).click();
    await page.getByRole('button', { name: 'My schemas', exact: true }).click();
    const owned = page.getByRole('button', { name: 'Explore Team tasks', exact: true });
    await expect(owned).toContainText(name);
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('library-mine.png'),
    });
    await page.getByRole('link', { name: 'Back to definition' }).click();
    await expect(page.getByRole('tab', { name: 'Versions', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await page.getByRole('link', { name: 'View public version ' + name + ' · 1.0.0' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/explore/schemas/' + name + '/1.0.0');
    await expect(page.getByRole('heading', { name: 'Team tasks' })).toBeVisible();
    const definition = page.getByRole('region', { name: 'Schema definition 1.0.0' });
    await definition.getByRole('searchbox').fill('owner');
    await expect(definition).toContainText('string · required');
    await expect(page.locator('body')).not.toContainText(privateValue);
    await shot('public');
  } finally {
    await cleanupProject(request, projectId);
  }
});
