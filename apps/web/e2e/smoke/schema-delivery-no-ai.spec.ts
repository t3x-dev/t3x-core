import { randomUUID } from 'node:crypto';
import { API_BASE, cleanupProject, createTestProject } from '../fixtures/api-helpers';
import { confirmAdoption, expectFixedSchemaReview } from '../fixtures/schema-review';
import { expect, test } from '../fixtures/test';
import { openDraft, prepareReview, saveField } from '../fixtures/workspace-tools';

test('no-AI definition adoption, native repair, reviewed decision and exact Commit export', async ({ page, request }, testInfo) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(10000);
  const { projectId } = await createTestProject(request, `No AI delivery ${randomUUID().slice(0, 8)}`);
  const workspaceId = 'care-delivery';
  const endpoint = `${API_BASE}/projects/${projectId}/workspaces/${workspaceId}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const repository = await request.get(`${API_BASE}/projects/${projectId}`);
    expect(repository.ok(), await repository.text()).toBe(true);
    const workspaceUrl = `${(await repository.json()).data.canonical_path}/workspace-shell?draft=${workspaceId}`;
    const workspace = { id: workspaceId, projectId, title: 'Daily care', targetBranch: 'main', status: 'draft', summary: '', updatedAt: new Date().toISOString(), baseCommitHash: null, sourceBundle: [], schemaBindings: [], schemaCandidate: { summary: '', fields: [] }, schemaReview: { verdict: 'ready', summary: '', gaps: [] }, yopsDraft: { id: 'care-draft', operations: [] }, outputTargets: [] };
    const saved = await request.patch(endpoint, { data: { workspace } });
    expect(saved.ok(), await saved.text()).toBe(true);
    await page.setViewportSize({ width: 1480, height: 960 });
    await page.goto(`/explore/schemas/t3x/care-checklist/1.0.0?studioTarget=${projectId}`, {
      waitUntil: 'networkidle',
    });
    await expect(page).toHaveURL(url => url.pathname === '/explore/schemas/t3x/care-checklist/1.0.0');
    await page.getByRole('button', { name: 'Use Schema', exact: true }).click();
    await page.getByLabel('Destination project', { exact: true }).selectOption(projectId);
    await page.getByRole('button', { name: 'Add to schema', exact: true }).click();
    await expect(page.getByRole('main', { name: 'Schema editor' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review changes', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Review changes', exact: true }).click();
    await confirmAdoption(page);
    await expectFixedSchemaReview(page);
    await expect(page.getByRole('region', { name: 'Workspace Review', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Commit', exact: true })).toBeEnabled();
    const applied = (await (await request.get(endpoint)).json()).data.workspace;
    expect(applied.schemaBindings[0].rootKey).toBe('candidate');
    expect(applied.schemaReview.verdict).toBe('ready');
    await page.goto(workspaceUrl, { waitUntil: 'networkidle' });
    await page.screenshot({ path: testInfo.outputPath('delivery-workspace.png'), animations: 'disabled' });

    // The first content arrives through the API, as from a connected app without AI in T3X.
    const change = async (operations: unknown[]) => {
      const current = (await (await request.get(`${endpoint}/authoring`)).json()).data;
      const response = await request.post(`${endpoint}/authoring/actions`, { data: {
        request_id: randomUUID(), expected_workspace_revision: current.workspaceRevision,
        expected_revision: current.compositionRevision, expected_ref_head: current.basis.refHead,
        operations,
      } });
      expect(response.ok(), await response.text()).toBe(true);
    };
    await change([{ set: { path: 'candidate', value: { checklist: { title: 'Dog care' }, items: { water: { done: false } } } } }]);
    await page.reload({ waitUntil: 'networkidle' });
    await saveField(page, 'title', 'Daily dog care');
    const browserReview = async () => {
      const response = page.waitForResponse(response => response.url().endsWith(`/workspaces/${workspaceId}/authoring/reviews`) && response.request().method() === 'POST');
      const panel = await prepareReview(page);
      const result = await response;
      expect(result.ok(), await result.text()).toBe(true);
      const { view } = (await result.json()).data;
      const snapshot = await request.get(`${endpoint}/transition/review-snapshots/latest`, {
        params: { transition_id: view.transition_id },
      });
      expect(snapshot.ok(), await snapshot.text()).toBe(true);
      const { snapshot_id: snapshotId, snapshot_digest: snapshotDigest, address_number: addressNumber } =
        (await snapshot.json()).data;
      await expect(panel.getByRole('link', { name: 'Open in Reviews' })).toHaveAttribute('href', new RegExp(`/reviews/${addressNumber}(?:\\?|$)`));
      expect(snapshotDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
      const { workspace_revision, ref_head, effect_digest, proposal_digest, statement_digests, policy_digest } = view.precondition;
      return { transition_id: view.transition_id, precondition: { workspace_revision, ref_head, effect_digest, proposal_digest, statement_digests, policy_digest: policy_digest ?? '' }, snapshotId, snapshotDigest };
    };
    const incomplete = await browserReview();
    await page.screenshot({ path: testInfo.outputPath('delivery-blocked.png'), animations: 'disabled' });
    await expect(page.getByRole('button', { name: 'Commit with override', exact: true })).toBeVisible();
    await change([{ set: { path: 'candidate/items/water/task', value: 'Refresh the water bowl' } }]);
    await page.reload({ waitUntil: 'networkidle' });
    await page.setViewportSize({ width: 390, height: 844 });
    await openDraft(page);
    await page.screenshot({ path: testInfo.outputPath('delivery-draft-mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1480, height: 960 });
    // A saved content edit makes the previous decision precondition stale.
    const stale = await request.post(`${endpoint}/transition/decide`, { data: { transition_id: incomplete.transition_id, precondition: incomplete.precondition, outcome: 'accepted' } });
    expect(stale.status(), await stale.text()).toBe(409);
    const repaired = await browserReview();
    expect(repaired.precondition.effect_digest).not.toBe(incomplete.precondition.effect_digest);
    await expect(page.getByRole('button', { name: 'Commit', exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('delivery-review.png'), fullPage: true, animations: 'disabled' });
    const decisionResponse = page.waitForResponse((response) => response.url().endsWith(`/workspaces/${workspaceId}/transition/decide`) && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Commit', exact: true }).click();
    const decision = await decisionResponse;
    expect(decision.ok(), await decision.text()).toBe(true);
    const result = (await decision.json()).data;
    expect(result.commit.schema).toBe('t3x/commit/v2');
    const commitHash = result.review_snapshot.objects.commit.digest;
    expect(commitHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.workspace.schemaBindings[0]).toEqual(applied.schemaBindings[0]);
    expect(result.workspace.schemaReview.verdict).toBe('ready');
    const retained = await request.get(`${endpoint}/transition/review-snapshots/${incomplete.snapshotId}`);
    expect(retained.ok()).toBe(true);
    expect((await retained.json()).data.snapshot_digest).toBe(incomplete.snapshotDigest);

    await page.goto(workspaceUrl);
    const settled = await openDraft(page);
    await settled.getByRole('button', { name: 'All content' }).click();
    await expect(settled).toContainText('Refresh the water bowl');
    await page.screenshot({ path: testInfo.outputPath('delivery-active.png'), animations: 'disabled' });
    const exported = await request.get(`${API_BASE}/commits/${encodeURIComponent(commitHash)}/export?project_id=${projectId}&format=json`);
    const repeatedExport = await request.get(`${API_BASE}/commits/${encodeURIComponent(commitHash)}/export?project_id=${projectId}&format=json`);
    const bytes = (await exported.json()).data.content as string;
    expect((await repeatedExport.json()).data.content).toBe(bytes);
    expect(bytes).toContain('Refresh the water bowl');
    await page.screenshot({ path: testInfo.outputPath('delivery-export.png'), animations: 'disabled' });
    // Later invalid content needs an explicit override that preserves failed checks
    // and cannot alter the earlier Commit export.
    const beforeOverride = (await (await request.get(`${endpoint}/authoring`)).json()).data;
    const editedResponse = await request.post(`${endpoint}/authoring/actions`, { data: {
      request_id: randomUUID(), expected_workspace_revision: beforeOverride.workspaceRevision,
      expected_revision: beforeOverride.compositionRevision, expected_ref_head: beforeOverride.basis.refHead,
      operations: [{ unset: { path: 'candidate/items/water/task' } }],
    } });
    expect(editedResponse.ok(), await editedResponse.text()).toBe(true);
    const edited = (await editedResponse.json()).data;
    const failedReviewResponse = await request.post(`${endpoint}/authoring/reviews`, { data: {
      request_id: randomUUID(), expected_workspace_revision: edited.workspaceRevision,
      expected_revision: edited.compositionRevision, expected_ref_head: beforeOverride.basis.refHead,
    } });
    expect(failedReviewResponse.ok(), await failedReviewResponse.text()).toBe(true);
    const failedReview = (await failedReviewResponse.json()).data.view;
    const overridePrecondition = { ...failedReview.precondition };
    delete overridePrecondition.ref_name;
    delete overridePrecondition.review_digest;
    const overriddenResponse = await request.post(`${endpoint}/transition/decide`, { data: { transition_id: failedReview.transition_id, precondition: overridePrecondition, outcome: 'overridden', decision_reason: 'Qualification: preserve a failed native check under an explicit override.' } });
    expect(overriddenResponse.ok(), await overriddenResponse.text()).toBe(true);
    const overridden = (await overriddenResponse.json()).data;
    expect(overridden.workspace.schemaReview.verdict).toBe('needs_review');
    expect(overridden.workspace.schemaReview.gaps.join(' ')).toContain('task');
    const originalExport = await request.get(`${API_BASE}/commits/${encodeURIComponent(commitHash)}/export?project_id=${projectId}&format=json`);
    expect((await originalExport.json()).data.content).toBe(bytes);
    expect(errors).toEqual([]);
  } finally { await cleanupProject(request, projectId); }
});
