import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
} from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

test('filter PRs and inspect the checks recorded for that proposal', async ({
  page,
  request,
}, testInfo) => {
  const { projectId, name } = await createTestProject(request, 'pr-list-' + Date.now());
  const url = `/${process.env.T3X_E2E_NAMESPACE || 't3x-dev'}/${name}/pull-requests`;
  const api = API_BASE + '/projects/' + projectId + '/pull-requests';
  const commit = (branch: string, value: number, parent?: string) =>
    createTestCommitFromTrees(request, projectId, [{ key: 'r', slots: { value }, children: [] }], {
      branch,
      message: 'Update the checklist count',
      ...(parent ? { parents: [parent] } : {}),
    });
  try {
    const main = await commit('main', 1);
    const source = await commit('review-checklist', 2, main);
    const response = await request.post(api, {
      data: {
        source_branch: 'review-checklist',
        target_branch: 'main',
        title: 'Finish the delivery checklist',
        expected_source_commit_id: source,
        expected_target_commit_id: main,
      },
    });
    expect(response.ok()).toBeTruthy();
    const { number, author_id: author, checks } = (await response.json()).data;
    expect(checks.length).toBeGreaterThan(0);

    await page.goto(url);
    const search = page.getByRole('searchbox', { name: 'Search pull requests' });
    const row = page.getByRole('button', {
      name: 'View PR #' + number + ': Finish the delivery checklist',
    });
    const shortcut = page.getByRole('link', { name: 'Checks for PR #' + number, exact: true });
    await expect(row).toContainText(author);
    await expect(row).toContainText('review-checklist');
    await expect(row).toContainText('main');
    await expect(shortcut).toContainText(String(checks.length));
    await page.screenshot({
      path: testInfo.outputPath('prlist-results.png'),
      animations: 'disabled',
    });

    for (const query of [author, '#' + number, 'review-checklist', 'Finish the delivery']) {
      await search.fill('unrelated-review');
      await expect(row).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: 'No matching open pull requests' })
      ).toBeVisible();
      await search.fill(query);
      await expect(row).toBeVisible();
    }
    await page.getByRole('tab', { name: /Closed/ }).click();
    await expect(row).toHaveCount(0);
    await page.getByRole('tab', { name: /Open/ }).click();
    await shortcut.click();
    await expect(page).toHaveURL(new RegExp('pr=' + number + '&prTab=checks'));
    await expect(page.getByRole('tab', { name: 'Checks', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByText(checks[0].title, { exact: true }).first()).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('prlist-checks.png'),
      animations: 'disabled',
    });
    const overview = page.getByRole('tab', { name: 'Overview' });
    const field = page.getByRole('button', { name: 'Inspect r.value', exact: true });
    await overview.click();
    await expect(page).toHaveURL(/prTab=overview/);
    await page.getByRole('button', { name: 'Review r.value', exact: true }).click();
    await expect(field).toHaveAttribute('aria-pressed', 'true');
    await expect(field).toBeFocused();
    await expect(page).toHaveURL(/prTab=structured-diff/);
    const mark = page.getByRole('checkbox', { name: 'Mark r.value as read' });
    await mark.check();
    await expect(page.getByRole('button', { name: 'Next unread' })).toBeDisabled();
    await expect(page.getByText('1 of 1 field read', { exact: true })).toBeVisible();
    await overview.click();
    await expect(page).toHaveURL(/prTab=overview/);
    await page.reload();
    await expect(page.getByText('Last viewed', { exact: false })).toContainText('r.value');
    await page.screenshot({
      path: testInfo.outputPath('proverview-resume.png'),
      animations: 'disabled',
    });
    await page.getByRole('button', { name: 'Continue review' }).click();
    await expect(field).toBeFocused();
    await page.screenshot({
      path: testInfo.outputPath('prchanges-field.png'),
      animations: 'disabled',
    });
    await expect(mark).toBeChecked();
    await mark.uncheck();
    await expect(page.getByRole('button', { name: 'Next unread' })).toBeEnabled();
    await page.reload();
    await expect(field).toBeFocused();
    await expect(mark).not.toBeChecked();

    await page.getByRole('tab', { name: 'Checks', exact: true }).click();
    const openCheck = page.getByRole('link', {
      name: 'Inspect ' + checks[0].title + ' in Run',
      exact: true,
    });
    await openCheck.click();
    await expect(page.getByRole('heading', { name: checks[0].title, exact: true })).toBeVisible();
    const original = page.url();
    expect(new URL(original).searchParams.get('check')).toBe(checks[0].id);
    await page.screenshot({
      path: testInfo.outputPath('prchecks-report.png'),
      animations: 'disabled',
    });
    await page.getByRole('link', { name: 'Back to PR #' + number + ' checks' }).click();
    await expect(openCheck).toBeVisible();

    const advanced = await commit('review-checklist', 3, source);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Previous checks' })).toBeVisible();
    await expect(page.getByTitle(advanced, { exact: true })).toBeVisible();
    await expect(page.getByText(/was the head of review-checklist when checked\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
    await page.screenshot({
      path: testInfo.outputPath('prchecks-old.png'),
      animations: 'disabled',
    });
    const updated = page.waitForResponse(
      (response) =>
        response.url().endsWith('/checks/rerun') && response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Rerun readiness' }).click();
    expect((await updated).ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'Readiness checks' })).toBeVisible();
    await expect(
      page
        .getByRole('complementary', { name: 'Check context' })
        .getByTitle(advanced, { exact: true })
    ).toBeVisible();
    await expect(openCheck).not.toHaveAttribute('href', new RegExp(checks[0].id));
    await page.screenshot({
      path: testInfo.outputPath('prchecks-refreshed.png'),
      animations: 'disabled',
    });
    await page.goto(original);
    await expect(page.getByText(/no longer in the saved PR summary/)).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('prchecks-replaced.png'),
      animations: 'disabled',
    });
    const draftHead = await commit('draft-checklist', 4, main);
    const draftResponse = await request.post(api, {
      data: {
        source_branch: 'draft-checklist',
        target_branch: 'main',
        title: 'Draft checklist',
        draft: true,
        expected_source_commit_id: draftHead,
        expected_target_commit_id: main,
      },
    });
    expect(draftResponse.ok()).toBeTruthy();
    const draft = (await draftResponse.json()).data;
    expect(draft.status).toBe('draft');
    await page.goto(url + '?pr=' + draft.number + '&prTab=checks');
    const startChecks = page.getByRole('button', { name: 'Run checks & leave draft' });
    await expect(startChecks).toBeEnabled();
    // The server already records both heads and a pending simulation for a new draft.
    expect(draft.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'merge_simulation', status: 'pending' }),
      ])
    );
    await expect(page.getByRole('link', { name: 'View details in Run' })).toBeVisible();
    await expect(page.getByText('Pending', { exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('prchecks-draft.png'),
      animations: 'disabled',
    });
    await startChecks.click();
    await expect(page.getByRole('button', { name: 'Rerun readiness' })).toBeEnabled();
    await expect(page.getByText('Pending', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'View details in Run' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('prchecks-started.png'),
      animations: 'disabled',
    });
    expect((await (await request.get(api + '/' + draft.number)).json()).data.status).toBe('ready');
  } finally {
    await cleanupProject(request, projectId);
  }
});

test('create from the inspected revisions only and reopen the existing PR', async ({
  page,
  request,
}, testInfo) => {
  const { projectId, name } = await createTestProject(request, 'pr-preview-' + Date.now());
  const url = `/${process.env.T3X_E2E_NAMESPACE || 't3x-dev'}/${name}/pull-requests`;
  const api = API_BASE + '/projects/' + projectId + '/pull-requests';
  const write = (branch: string, title: string, note: string, parent?: string) =>
    createTestCommitFromTrees(
      request,
      projectId,
      [{ key: 'checklist', slots: { title, note }, children: [] }],
      { branch, message: 'Adjust checklist ' + branch, ...(parent ? { parents: [parent] } : {}) }
    );
  const projectPR = () =>
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/projects/' + projectId + '/pull-requests')
    );
  const capture = (name: string) =>
    page.screenshot({
      path: testInfo.outputPath('prnew-' + name + '.png'),
      animations: 'disabled',
    });
  try {
    const common = await write('main', 'Setup', 'Initial notes');
    const source = await write('delivery', 'Review weekly delivery', 'Initial notes', common);
    const target = await write('main', 'Setup', 'Only added on main', common);
    await page.goto(url);
    await page.getByRole('button', { name: 'Create PR' }).click();
    const pane = page.getByRole('region', { name: 'Change preview' });
    await expect(pane).toContainText('Review weekly delivery');
    await expect(pane).toContainText('Setup');
    await expect(pane).not.toContainText('Only added on main');
    await expect(page.getByRole('region', { name: 'Branch comparison' })).toContainText(
      'Common ancestor'
    );
    await page.getByLabel('Title', { exact: true }).fill('Clarify the delivery checklist');
    await page.getByLabel('Description', { exact: true }).fill('Make the weekly process explicit.');
    await capture('compare');
    const updated = await write(
      'delivery',
      'Review weekly delivery on Friday',
      'Initial notes',
      source
    );
    const create = page.getByRole('button', { name: 'Create pull request', exact: true });
    const stale = projectPR();
    await create.click();
    const rejected = await stale;
    expect(rejected.status()).toBe(409);
    expect(rejected.request().postDataJSON()).toMatchObject({
      expected_source_commit_id: source,
      expected_target_commit_id: target,
    });
    await expect(page.getByText(/A branch moved after comparison/)).toBeVisible();
    await expect(create).toBeDisabled();
    expect((await (await request.get(api + '?limit=20')).json()).data.pull_requests).toEqual([]);
    await capture('moved');
    await page.getByRole('button', { name: 'Refresh branch comparisons' }).click();
    await expect(pane).toContainText('Review weekly delivery on Friday');
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue(
      'Clarify the delivery checklist'
    );
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue(
      'Make the weekly process explicit.'
    );
    await capture('refreshed');
    const sending = projectPR();
    await create.click();
    const saved = await sending;
    expect(saved.status()).toBe(201);
    expect(saved.request().postDataJSON()).toMatchObject({
      expected_source_commit_id: updated,
      expected_target_commit_id: target,
    });
    const { number } = (await saved.json()).data;
    const record = (await (await request.get(api + '/' + number)).json()).data;
    expect(record).toMatchObject({
      title: 'Clarify the delivery checklist',
      description: 'Make the weekly process explicit.',
      source_commit_id: updated,
      target_base_commit_id: target,
    });
    await page.goto(url);
    await page.getByRole('button', { name: 'Create PR' }).click();
    const existing = page.getByRole('button', { name: 'View PR #' + number, exact: true });
    await expect(existing).toBeVisible();
    await expect(create).toBeDisabled();
    await capture('existing');
    await existing.click();
    await expect(page.getByRole('heading', { name: record.title, exact: true })).toBeVisible();
    expect((await (await request.get(api + '?limit=20')).json()).data.pull_requests).toHaveLength(
      1
    );
    const close = page.getByRole('button', { name: 'Close PR' });
    await expect(close).toBeEnabled();
    const start = await close.boundingBox();
    await close.click();
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await expect(cancel).toBeVisible();
    expect(await cancel.boundingBox()).toEqual(start);
    await expect(page.getByRole('button', { name: 'Merge PR' })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('prfinish-close-confirm.png'),
      animations: 'disabled',
    });
    await cancel.click();
    await expect(close).toBeEnabled();
    expect((await (await request.get(api + '/' + number)).json()).data.status).toBe(record.status);
    await close.click();
    const [closed] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith('/pull-requests/' + number + '/close') && r.request().method() === 'POST'
      ),
      page.getByRole('button', { name: 'Confirm close' }).click(),
    ]);
    expect(closed.status()).toBe(200);
    const after = (await (await request.get(api + '/' + number)).json()).data;
    expect(after.status).toBe('closed');
    expect(after.merge_commit_id).toBeNull();
    expect(after.current_heads).toMatchObject({
      source_commit_id: updated,
      target_commit_id: target,
    });
    expect(after.activity.filter((item: { type: string }) => item.type === 'closed')).toHaveLength(
      1
    );
    await expect(page.getByText(/closed without merging.*was not changed/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Result commit/ })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('prfinish-close-receipt.png'),
      animations: 'disabled',
    });
    await existing.click();
    await page.getByRole('tab', { name: 'Overview' }).click();
    await expect(page.getByText('Closed without merging.', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Result commit/ })).toHaveCount(0);
    await expect(close).toHaveCount(0);
    await expect(page.getByText(/Loading the merge comparison/)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Checks before closure' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('prfinish-closed.png'),
      animations: 'disabled',
    });
    await page.getByRole('tab', { name: 'Activity' }).click();
    const trail = page.getByRole('region', { name: 'Pull request audit trail' });
    await expect(trail.getByRole('listitem')).toHaveCount(after.activity.length);
    const row = trail
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: 'Closed', exact: true }) });
    await expect(row).toContainText('closed without merging');
    const closer = after.activity.find((item: { type: string }) => item.type === 'closed').actor_id;
    await expect(row).toContainText(closer === 'current-user' ? 'Actor not recorded' : closer);
    await expect(trail.getByRole('link', { name: /result commit/i })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('prfinish-activity-closed.png'),
      animations: 'disabled',
    });
  } finally {
    await cleanupProject(request, projectId);
  }
});
