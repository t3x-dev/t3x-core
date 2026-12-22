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
      await expect(page.getByRole('heading', { name: 'No matching open pull requests' })).toBeVisible();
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
  } finally {
    await cleanupProject(request, projectId);
  }
});
