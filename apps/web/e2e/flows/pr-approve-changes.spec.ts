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
import type { DemoTreeNode } from '../fixtures/open-source-demo-datasets';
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

test('decide a conflict and tick a change, then check the whole result against the Schema', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'approve');
  try {
    await createTestBranch(request, fixture.projectId, 'ideas', { parentBranch: 'main' });
    const source = await commitChange(request, fixture, 'ideas', {
      'prd/title': 'Title from ideas',
      'prd/requirements/keep_me': requirement('Keep me'),
      'prd/requirements/me_too': requirement('Me too'),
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
    await expect(page.getByRole('button', { name: 'Use change: prd.title' })).toBeFocused();
    await page.getByRole('button', { name: 'Keep main: prd.title' }).click();
    const ticked = page.getByRole('checkbox', { name: 'Reviewed: prd.requirements.me_too' });
    await ticked.check();
    // The last decision checks the result by itself.
    const merge = page.getByRole('button', { name: 'Merge PR' });
    await expect(merge).toBeEnabled();
    await expect(ticked).toBeChecked();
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
    expect(content).toContain('me_too');
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('an own value that breaks a rule says so, and the next value is checked by itself', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'own');
  const path = 'prd/requirements/continue_after_commit/priority';
  try {
    await createTestBranch(request, fixture.projectId, 'ideas', { parentBranch: 'main' });
    const source = await commitChange(request, fixture, 'ideas', { [path]: 'should' });
    const target = await commitChange(request, fixture, 'main', { [path]: 'could' });
    const pr = await post(request, `/projects/${fixture.projectId}/pull-requests`, {
      source_branch: 'ideas',
      target_branch: 'main',
      title: 'Ideas',
      expected_source_commit_id: source,
      expected_target_commit_id: target,
    });
    await page.goto(`${fixture.repoPath}/pull-requests?pr=${pr.number}`);
    await expect(page.getByText('Changed on both', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('asked.png'), animations: 'disabled' });
    const name = path.replaceAll('/', '.');
    await page.getByRole('button', { name: `Write my own value for ${name}` }).click();
    const own = page.getByRole('textbox', { name: `My own value for ${name}` });
    await own.press('ControlOrMeta+a');
    // Slow typing with a pause, as people do. The check must not take the field away.
    await own.pressSequentially('crit', { delay: 60 });
    await page.waitForTimeout(1500);
    await page.keyboard.type('ical', { delay: 60 });
    await expect(own).toHaveValue('critical');
    await own.blur();
    const broken = page.getByRole('list', { name: 'Broken rules' });
    await expect(broken).toContainText('Priority');
    await expect(broken.getByText('Own value', { exact: true })).toBeVisible();
    await expect(page.getByText('✓ Fits')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('broken.png'), animations: 'disabled' });
    await own.fill('must');
    await own.blur();
    await expect(page.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
    await expect(broken).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('fixed.png'), animations: 'disabled' });
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('merge every change of a branch, and write an own value for a conflict', async ({
  page,
  request,
}) => {
  const { projectId, name } = await createTestProject(request, 'pr-items-' + Date.now());
  const commit = (branch: string, slots: DemoTreeNode['slots'], expectedHead?: string) =>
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
    // A change without a conflict has nothing to choose.
    await expect(page.getByRole('group', { name: 'Review trip.price' }).getByRole('button')).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Reviewed: trip.price' }).check();
    await expect(page.getByText('Decisions saved', { exact: true })).toBeVisible();
    const overview = page.getByRole('tabpanel', { name: 'Overview' });
    for (const count of ['2 unreviewed', '1 rewritten', '1 reviewed'])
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
      packing: ['map', 'jacket', 'suitcase', 'camera'],
      price: 95,
    });
  } finally {
    await cleanupProject(request, projectId);
  }
});

test('a merge tries the other pull requests at once, and a branch is updated only on request', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'early-check');
  const project = `/projects/${fixture.projectId}`;
  try {
    const open = async (branch: string, changes: Record<string, unknown>) => {
      await createTestBranch(request, fixture.projectId, branch, { parentBranch: 'main' });
      return post(request, `${project}/pull-requests`, {
        source_branch: branch,
        target_branch: 'main',
        title: branch,
        expected_source_commit_id: await commitChange(request, fixture, branch, changes),
        expected_target_commit_id: fixture.commitHash,
      });
    };
    const first = await open('first', { 'prd/title': 'Title from first' });
    const fits = await open('fits', { 'prd/requirements/me_too': requirement('Me too') });
    const clashes = await open('clashes', { 'prd/title': 'Another title' });
    await post(request, `${project}/pull-requests/${first.number}/merge`, {
      expected_source_commit_id: first.source_commit_id,
      expected_target_commit_id: first.target_base_commit_id,
      strategy: 'deterministic_merge',
    });

    // Nobody opened this pull request, and the list already knows that it needs an answer.
    const status = async () =>
      (await (await request.get(`${API_BASE}${project}/pull-requests/${clashes.number}`)).json())
        .data.status;
    await expect.poll(status).toBe('blocked');

    await page.goto(`${fixture.repoPath}/pull-requests?pr=${fits.number}`);
    await expect(page.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('fits.png'), animations: 'disabled' });
    const update = page.getByRole('button', { name: 'Update branch' });
    await update.click();
    await expect(update).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('updated.png'), animations: 'disabled' });

    await page.goto(`${fixture.repoPath}/pull-requests?pr=${clashes.number}`);
    await expect(page.getByText('Changed on both')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Update branch' })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('clashes.png'), animations: 'disabled' });
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});
