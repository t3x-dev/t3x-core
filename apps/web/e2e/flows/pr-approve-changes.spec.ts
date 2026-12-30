import type { APIRequestContext } from '@playwright/test';
import {
  API_BASE,
  cleanupProject,
  createTestBranch,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import {
  createRenewedWorkspaceFixture,
  prepareWorkspaceChange,
  type RenewedWorkspaceFixture,
} from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';

const requirement = (title: string) => ({ title, priority: 'must', acceptance: [title] });

async function post(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(API_BASE + path, { data });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).data;
}

/** Commit one value on a branch, starting from the fixture's first commit. */
async function commitChange(
  request: APIRequestContext,
  fixture: RenewedWorkspaceFixture,
  branch: string,
  changes: Record<string, unknown>
) {
  let head = fixture.commitHash;
  const project = '/projects/' + fixture.projectId;
  const workspaceId = 'workspace_branch:' + branch;
  for (const [path, value] of Object.entries(changes)) {
    const view = await prepareWorkspaceChange(request, {
      projectId: fixture.projectId,
      workspaceId,
      expectedHead: head,
      path,
      value,
    });
    const transition = `${project}/transitions/${view.transition_id}`;
    const decision = await post(request, transition + '/decisions', {
      request_id: 'accept-' + view.transition_id,
      outcome: 'accepted',
      precondition: view.precondition,
    });
    const commit = await post(request, transition + '/commits', {
      request_id: 'commit-' + view.transition_id,
      decision_digest: decision.decision_digest,
      expected_head: view.precondition.ref_head,
    });
    head = commit.commit_digest;
  }
  return head;
}

test('approve, keep and leave out changes one by one, then check the result against the Schema', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'approve');
  try {
    await createTestBranch(request, fixture.projectId, 'ideas', { parentBranch: 'main' });
    const source = await commitChange(request, fixture, 'ideas', {
      'prd/title': 'Title from ideas',
      'prd/requirements/keep_me': requirement('Keep me'),
      'prd/requirements/drop_me': requirement('Drop me'),
    });
    const target = await commitChange(request, fixture, 'main', { 'prd/title': 'Title from main' });
    const pr = await post(request, `/projects/${fixture.projectId}/pull-requests`, {
      source_branch: 'ideas',
      target_branch: 'main',
      title: 'Ideas',
      expected_source_commit_id: source,
      expected_target_commit_id: target,
    });

    await page.goto(`${fixture.repoPath}/pull-requests?pr=${pr.number}`);
    await page.getByRole('button', { name: 'Resolve conflicts' }).click();
    await expect(page.getByRole('button', { name: 'Approve prd.title' })).toBeFocused();
    await page.getByRole('button', { name: 'Keep main: prd.title' }).click();
    await page.getByRole('button', { name: 'Leave out: prd.requirements.drop_me' }).click();
    await page.getByRole('button', { name: 'Check result' }).click();
    const merge = page.getByRole('button', { name: 'Merge PR' });
    await expect(merge).toBeEnabled();
    await expect(
      page.getByRole('button', { name: 'Leave out: prd.requirements.drop_me' })
    ).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: testInfo.outputPath('decided.png'), animations: 'disabled' });
    await merge.click();
    await page.getByRole('button', { name: 'Confirm merge' }).click();
    await expect(page.getByText('Merged', { exact: true }).first()).toBeVisible();

    const url = `${API_BASE}/projects/${fixture.projectId}/pull-requests/${pr.number}`;
    const merged = (await (await request.get(url)).json()).data;
    const commit = await request.get(
      `${API_BASE}/commits/${encodeURIComponent(merged.merge_commit_id)}?project_id=${fixture.projectId}`
    );
    const content = JSON.stringify((await commit.json()).data.commit.content);
    expect(content).toContain('Title from main');
    expect(content).toContain('keep_me');
    expect(content).not.toContain('drop_me');
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('take one list item, leave out another, refuse a clean change and write an own value', async ({
  page,
  request,
}) => {
  const { projectId, name } = await createTestProject(request, 'pr-items-' + Date.now());
  const commit = (branch: string, slots: Record<string, unknown>, expectedHead?: string) =>
    createTestCommitFromTrees(request, projectId, [{ key: 'trip', slots, children: [] }], {
      branch,
      message: branch,
      ...(expectedHead ? { expectedHead } : {}),
    });
  try {
    const base = await commit('main', { hotel: 'Hana', packing: ['map'], price: 120 });
    const source = await commit(
      'ideas',
      { hotel: 'Gojo', packing: ['map', 'jacket', 'suitcase'], price: 95 },
      base
    );
    const target = await commit(
      'main',
      { hotel: 'Ryokan', packing: ['map', 'camera'], price: 120 },
      base
    );
    const pr = await post(request, `/projects/${projectId}/pull-requests`, {
      source_branch: 'ideas',
      target_branch: 'main',
      title: 'Ideas',
      expected_source_commit_id: source,
      expected_target_commit_id: target,
    });

    await page.goto(
      `/${process.env.T3X_E2E_NAMESPACE || 't3x-dev'}/${name}/pull-requests?pr=${pr.number}`
    );
    await page.getByRole('button', { name: 'Write my own value for trip.hotel' }).click();
    const own = page.getByRole('textbox', { name: 'My own value for trip.hotel' });
    await expect(own).toBeFocused();
    await own.fill('Gojo, two nights');
    await page.getByRole('button', { name: 'Leave out: trip.packing: suitcase' }).click();
    await page.getByRole('button', { name: 'Keep main: trip.price' }).click();
    await expect(page.getByText('Decisions saved', { exact: true })).toBeVisible();
    const overview = page.getByRole('tabpanel', { name: 'Overview' });
    for (const count of ['1 included, not reviewed yet', '1 rewritten', '2 not approved'])
      await expect(overview).toContainText(count);

    // Each side names the commit that gave its value.
    await overview.getByLabel('Where trip.packing: jacket comes from').click();
    const jacket = overview
      .getByRole('listitem')
      .filter({ has: page.getByLabel('Where trip.packing: jacket comes from') });
    await expect(jacket.getByRole('region', { name: 'On main' })).toContainText('Not there yet');
    const proposed = jacket.getByRole('region', { name: 'On ideas' });
    await expect(proposed.getByRole('link', { name: 'ideas' })).toBeVisible();
    await proposed.getByRole('link', { name: 'ideas' }).click();
    await expect(page).toHaveURL(/history/);

    await page.goBack();
    await expect(own).toHaveValue('Gojo, two nights');
    await page.getByRole('button', { name: 'Merge PR' }).click();
    await page.getByRole('button', { name: 'Confirm merge' }).click();
    await expect(page.getByText('Merged', { exact: true }).first()).toBeVisible();

    const merged = await request.get(`${API_BASE}/projects/${projectId}/pull-requests/${pr.number}`);
    const digest = (await merged.json()).data.merge_commit_id;
    const result = await request.get(
      `${API_BASE}/commits/${encodeURIComponent(digest)}?project_id=${projectId}`
    );
    expect((await result.json()).data.commit.content.trees[0].slots).toEqual({
      hotel: 'Gojo, two nights',
      packing: ['map', 'jacket', 'camera'],
      price: 120,
    });
  } finally {
    await cleanupProject(request, projectId);
  }
});
