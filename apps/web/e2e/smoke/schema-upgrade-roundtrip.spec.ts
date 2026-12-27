import { randomUUID } from 'node:crypto';
import { confirmAdoption, expectFixedSchemaReview } from '../fixtures/schema-review';
import { expect, test } from '../fixtures/test';
import {
  API_BASE,
  cleanupProject,
  createTestBranch,
  createTestMaterial,
  createTestProject,
} from '../fixtures/api-helpers';
import { generatePrdSchemaCandidateFields } from '../fixtures/test-data-factory';

test('reviews a real published upgrade and retains the exact target Workspace through the return path', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120000);
  const { projectId } = await createTestProject(request, `Upgrade ${randomUUID().slice(0, 8)}`);
  const root = `${API_BASE}/projects/${projectId}`;
  const publisherWorkspaceId = 'publisher-definition';
  const targetWorkspaceId = 'workspace_branch:target';
  const unrelatedWorkspaceId = 'workspace_branch:unrelated';
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  async function workspace(id: string) {
    return (await (await request.get(`${root}/workspaces/${id}`)).json()).data.workspace;
  }
  try {
    const sourceEvidence = await createTestMaterial(
      request,
      projectId,
      'Product teams need reviewable definition upgrades with exact impact.'
    );
    const publisherCreated = await request.patch(
      `${root}/workspaces/${encodeURIComponent(publisherWorkspaceId)}`,
      {
        data: {
          workspace: {
            id: publisherWorkspaceId,
            projectId,
            title: 'Publisher definition',
            targetBranch: 'main',
            status: 'draft',
            summary: '',
            updatedAt: new Date().toISOString(),
            baseCommitHash: null,
            sourceBundle: [sourceEvidence],
            schemaBindings: [],
            schemaCandidate: { summary: '', fields: generatePrdSchemaCandidateFields() },
            schemaReview: { verdict: 'ready', summary: '', gaps: [] },
            yopsDraft: { id: `draft:${publisherWorkspaceId}`, operations: [] },
            outputTargets: [],
          },
        },
      }
    );
    expect(publisherCreated.ok(), await publisherCreated.text()).toBe(true);
    await createTestBranch(request, projectId, 'target', { parentBranch: 'main' });
    await createTestBranch(request, projectId, 'unrelated', { parentBranch: 'main' });
    const targetResponse = await request.get(
      `${root}/workspaces/${encodeURIComponent(targetWorkspaceId)}`
    );
    if (targetResponse.status() === 404) {
      const created = await request.patch(
        `${root}/workspaces/${encodeURIComponent(targetWorkspaceId)}`,
        {
          data: {
            workspace: {
              id: targetWorkspaceId,
              projectId,
              title: 'Branch workspace: target',
              targetBranch: 'target',
              status: 'draft',
              summary: '',
              updatedAt: new Date().toISOString(),
              baseCommitHash: null,
              sourceBundle: [],
              schemaBindings: [],
              schemaCandidate: { summary: '', fields: [] },
              schemaReview: { verdict: 'ready', summary: '', gaps: [] },
              yopsDraft: { id: `draft:${targetWorkspaceId}`, operations: [] },
              outputTargets: [],
            },
          },
        }
      );
      expect(created.ok(), await created.text()).toBe(true);
    } else {
      expect(targetResponse.ok(), await targetResponse.text()).toBe(true);
    }
    const canonicalName = `upgrade-${projectId}/definition`;
    let compositionRevision = 0;
    for (const [version, modules] of [
      ['1.0.0', [{ canonicalName: 't3x/prd-core', version: '1.1.0', presentationOrder: 10 }]],
      [
        '2.0.0',
        [
          { canonicalName: 't3x/prd-core', version: '1.1.0', presentationOrder: 10 },
          { canonicalName: 't3x/prd-system-architecture', version: '1.0.0', presentationOrder: 20 },
        ],
      ],
    ] as const) {
      const current = await workspace(publisherWorkspaceId);
      const response = await request.put(`${root}/workspaces/${encodeURIComponent(publisherWorkspaceId)}/schema-composition`, {
        data: {
          composition: {
            apiVersion: 't3x.dev/yschema-composition/v2',
            id: 'upgrade',
            revision: compositionRevision,
            status: 'draft',
            modules,
          },
          if_revision: current.revision,
        },
      });
      expect(response.ok(), await response.text()).toBe(true);
      const compiled = (await response.json()).data;
      compositionRevision = compiled.composition.revision;
      const published = await request.post(
        `${root}/workspaces/${encodeURIComponent(publisherWorkspaceId)}/schema-composition/publish`,
        {
          data: {
            composition_revision: compiled.composition.revision,
            composition_hash: compiled.preview.compositionHash,
            canonical_name: canonicalName,
            version,
            title: 'Release definition',
            visibility: 'community',
          },
        }
      );
      expect(published.ok(), await published.text()).toBe(true);
    }
    const added = await request.post(`${root}/schema-studio/candidates`, {
      data: { sourceProjectId: projectId, canonicalName, version: '1.0.0' },
    });
    expect(added.ok()).toBe(true);
    const first = (await added.json()).data;
    const selectRelease = async (id: string) => {
      const selection = { candidateIds: [id], workspaceId: targetWorkspaceId };
      const reviewed = await request.post(`${root}/schema-studio/preview`, { data: selection });
      expect(reviewed.ok(), await reviewed.text()).toBe(true);
      const preview = (await reviewed.json()).data;
      const applied = await request.post(`${root}/schema-studio/apply`, {
        data: { ...selection, ifRevision: preview.workspace.revision, reviewHash: preview.reviewHash },
      });
      expect(applied.ok(), await applied.text()).toBe(true);
      return (await applied.json()).data.outcome;
    };
    expect(await selectRelease(first.id)).toBe('bound');
    const upgradeCandidateResponse = await request.post(`${root}/schema-studio/candidates`, {
      data: { sourceProjectId: projectId, canonicalName, version: '2.0.0' },
    });
    expect(upgradeCandidateResponse.ok(), await upgradeCandidateResponse.text()).toBe(true);
    const upgradeCandidate = (await upgradeCandidateResponse.json()).data;
    expect(await selectRelease(upgradeCandidate.id)).toBe('pending_preparation');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(
      `/project/${projectId}?tab=schemas&schemaView=studio&candidate=${upgradeCandidate.id}&workspace=${encodeURIComponent(targetWorkspaceId)}`,
      {
      waitUntil: 'networkidle',
      }
    );
    await expect(page.getByRole('region', { name: 'Schema Studio' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Name system_architecture', exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('upgrade-active.png'),
      animations: 'disabled',
    });
    const capture = (name: string) => page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
    const beforeChanges = await workspace(targetWorkspaceId);
    const versions = page.getByRole('tab', { name: 'Versions', exact: true });
    await versions.click();
    const releases = page.getByRole('region', { name: 'Published versions' });
    const older = page.getByRole('button', { name: 'View ' + canonicalName + ' · 1.0.0' });
    const newer = page.getByRole('button', { name: 'View ' + canonicalName + ' · 2.0.0' });
    await expect(older).toBeVisible();
    await expect(releases.locator('time')).toHaveCount(2);
    await expect(releases.locator('time').first()).not.toHaveText('Time unknown');
    await expect(page.getByText('Source · ' + canonicalName + ' · 2.0.0', { exact: true })).toBeVisible();
    await capture('versions-releases');
    await expect(releases.getByRole('listitem').filter({ has: older })).toContainText('In use by Workspace');
    await expect(releases.getByRole('listitem').filter({ has: newer })).not.toContainText('In use by Workspace');
    await newer.click();
    await expect(releases.getByRole('region', { name: 'Published definition 2.0.0' })).toContainText('system_architecture');
    await older.click();
    const previous = releases.getByRole('region', { name: 'Published definition 1.0.0' });
    await expect(previous).toContainText('requirements');
    await expect(previous).not.toContainText('system_architecture');
    await previous.getByRole('button', { name: 'Back to versions' }).click();
    await expect(older).toBeFocused();
    await older.click();
    await expect(previous).toBeVisible();
    await previous.scrollIntoViewIfNeeded();
    await capture('versions-older');
    await releases.getByRole('button', { name: 'Compare from ' + canonicalName + ' · 1.0.0' }).click();
    const changes = page.getByRole('region', { name: 'Schema comparison' });
    await changes.getByRole('button', { name: 'Published versions' }).click();
    await expect(changes.getByLabel('Before release').locator('option:checked')).toHaveText(canonicalName + ' · 1.0.0');
    await expect(changes.getByLabel('After release').locator('option:checked')).toHaveText(canonicalName + ' · 2.0.0');
    const filter = changes.getByRole('searchbox', { name: 'Filter changed paths' });
    await filter.fill('system_architecture');
    const addedField = changes.getByRole('button', { name: /^Inspect nodes\/system_architecture\// }).first();
    const path = await addedField.getAttribute('aria-label');
    await expect(addedField).toHaveAccessibleDescription(/^Added/);
    await addedField.click();
    await capture('changes-published');
    await capture('versions-comparison');
    await changes.getByRole('button', { name: 'Swap versions' }).click();
    await expect(changes.getByLabel('Before release').locator('option:checked')).toHaveText(canonicalName + ' · 2.0.0');
    await expect(filter).toHaveValue('system_architecture');
    await expect(changes.getByRole('button', { name: path!, exact: true })).toHaveAccessibleDescription(/^Removed/);
    await capture('changes-reversed');
    await versions.click();
    await expect(older).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('tab', { name: 'Changes', exact: true }).click();
    await expect(changes.getByLabel('Before release').locator('option:checked')).toHaveText(canonicalName + ' · 2.0.0');
    await changes.getByRole('button', { name: 'Draft impact', exact: true }).click();
    await expect(changes.getByRole('region', { name: 'Draft assessment' })).toBeVisible();
    await capture('changes-impact');
    await changes.getByRole('button', { name: 'Candidate', exact: true }).click();
    await expect(filter).toBeVisible();
    await filter.fill('system_architecture');
    await expect(addedField).toHaveAccessibleDescription(/^Added/);
    await capture('changes-candidate');
    const afterChanges = await workspace(targetWorkspaceId);
    expect(afterChanges.revision).toBe(beforeChanges.revision);
    expect(afterChanges.schemaBindings).toEqual(beforeChanges.schemaBindings);
    await page.getByRole('tab', { name: 'Structure', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Preview candidate adoption', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Preview candidate adoption', exact: true }).click();
    const adoption = page.getByRole('region', { name: 'Confirm Schema adoption' });
    await expect(adoption).toContainText('2.0.0');
    await capture('adoption-upgrade');
    await confirmAdoption(page);
    await expectFixedSchemaReview(page);
    await expect(page.getByRole('region', { name: 'Workspace Review' })).toBeVisible();
    await expect(page).toHaveURL(/\/reviews\/\d+(?:\?|$)/);
    await page.getByRole('navigation', { name: 'Review subject' }).getByRole('button', { name: 'Schema', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Schema review' })).toContainText('system_architecture');
    await page.screenshot({ path: testInfo.outputPath('upgrade-review.png'), animations: 'disabled' });
    await page.getByRole('link', { name: 'Open Workspace', exact: true }).click();
    await expect(page).toHaveURL((url) =>
      url.pathname.endsWith('/branches/target/workspace-shell') &&
      !url.searchParams.has('workspace')
    );
    await expect(page.getByRole('button', { name: 'Open tools', exact: true })).toBeVisible();
    const current = await workspace(targetWorkspaceId);
    // Review prepares the upgraded Draft but cannot advance committed history.
    expect(current.schemaBindings[0]).toMatchObject({ mode: 'pinned', canonicalName, version: '2.0.0' });
    expect(current.baseCommitHash).toBeNull();
    expect(current.lastCommitHash ?? null).toBeNull();
    expect((await workspace(unrelatedWorkspaceId)).schemaBindings).toEqual([]);
    const candidates = (await (await request.get(`${root}/schema-studio/candidates`)).json()).data
      .items;
    expect(candidates.find((item: { id: string }) => item.id === first.id).source.version).toBe(
      '1.0.0'
    );
    await page.goto(`/project/${projectId}?tab=workspaces&branch=target&workspace=${encodeURIComponent(targetWorkspaceId)}`, {
      waitUntil: 'networkidle',
    });
    await expect(page.getByRole('region', { name: 'Workspace detail' })).toContainText(
      'Branch workspace: target'
    );
    await page.getByRole('button', { name: 'Open Draft', exact: true }).click();
    await page.getByRole('navigation', { name: 'Workspace tools' }).getByRole('button', { name: 'Structure', exact: true }).click();
    await page.getByRole('navigation', { name: 'Draft subject' }).getByRole('button', { name: 'Schema', exact: true }).click();
    await expect(page.getByLabel('Workspace schema')).not.toHaveValue('');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath('upgrade-mobile.png'),
      animations: 'disabled',
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    expect(errors).toEqual([]);
  } finally {
    await cleanupProject(request, projectId);
  }
});
