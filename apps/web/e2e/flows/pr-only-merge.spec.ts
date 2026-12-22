import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
  listTestBranches,
} from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

for (const side of ['source', 'target'] as const) {
  test('only PR review publishes a cross-branch merge: ' + side, async ({ page, request }) => {
    const { projectId, name } = await createTestProject(
      request,
      'pr-merge-' + side + '-' + Date.now()
    );
    const root = `/${process.env.T3X_E2E_NAMESPACE || 't3x-dev'}/${name}`;
    const prApi = API_BASE + '/projects/' + projectId + '/pull-requests';
    const write = (branch: string, a: number, b: number, parent?: string) =>
      createTestCommitFromTrees(request, projectId, [{ key: 'r', slots: { a, b }, children: [] }], {
        branch,
        message: branch + ' edit ' + a,
        ...(parent ? { parents: [parent] } : {}),
      });
    const read = async (hash: string) => {
      const response = await request.get(
        API_BASE + '/commits/' + encodeURIComponent(hash) + '?project_id=' + projectId
      );
      expect(response.ok()).toBeTruthy();
      return (await response.json()).data.commit;
    };
    const mainHead = async () =>
      (await listTestBranches(request, projectId)).find((b) => b.name === 'main')?.head_commit_hash;
    try {
      const base = await write('main', 1, 0);
      const source = await write('feature', 2, 0, base);
      const target = await write('main', 3, 9, base);
      expect((await read(source)).parents).toEqual([base]);
      expect((await read(target)).parents).toEqual([base]);
      expect(await mainHead()).toBe(target);
      if (side === 'source') {
        await page.goto(root + '?view=canvas');
        const featureNode = page
          .locator('.react-flow__node')
          .filter({ hasText: 'feature edit 2' })
          .first();
        await featureNode.click();
        await expect(page.getByRole('button', { name: /^View Diff Changes$/i })).toBeVisible();
        await expect(
          page.getByRole('button', { name: /start merge|execute merge|^merge$|merge into main/i })
        ).toHaveCount(0);
      }
      const pr = await request.post(prApi, {
        data: {
          source_branch: 'feature',
          target_branch: 'main',
          title: 'Review ' + side + ' choice',
          expected_source_commit_id: source,
          expected_target_commit_id: target,
        },
      });
      expect(pr.ok()).toBeTruthy();
      const { number, merge_draft_id: draftId } = (await pr.json()).data;
      expect(draftId).toBeTruthy();
      const prUrl = prApi + '/' + number;
      if (side === 'source') {
        for (const [method, path] of [
          ['POST', 'prepare'],
          ['POST', 'execute'],
          ['POST', 'drafts'],
          ['GET', 'drafts/' + draftId],
          ['PATCH', 'drafts/' + draftId],
          ['DELETE', 'drafts/' + draftId],
          ['GET', 'drafts/' + draftId + '/checks'],
          ['POST', 'drafts/' + draftId + '/suggest/0'],
          ['POST', 'drafts/' + draftId + '/suggest-frame/r'],
          ['POST', 'drafts/' + draftId + '/commit'],
        ]) {
          const removed = await request.fetch(API_BASE + '/merge/' + path, { method });
          expect(removed.status(), method + ' ' + path).toBe(404);
        }
        await page.goto(
          root +
            '/branches/main/diff?base=' +
            encodeURIComponent(source) +
            '&target=' +
            encodeURIComponent(target)
        );
        await expect(page.getByRole('button', { name: 'Start Merge' })).toHaveCount(0);
        await page.getByRole('button', { name: 'Open pull requests' }).click();
        await expect(page).toHaveURL(/\/pull-requests(?:\?|$)/);
        await page.goto(root + '/merge/old-draft');
        await expect(page).toHaveURL(/\/pull-requests(?:\?|$)/);
        await page.goto('/project/' + projectId + '/merge/' + draftId + '?pullRequest=' + number);
        await expect(page.getByRole('radio', { name: 'Use feature for a' })).toBeVisible();
        await page.goto(root + '/merge/other-draft?pullRequest=' + number);
        await expect(page.getByText(/merge link is no longer available/)).toBeVisible();
        expect(await mainHead()).toBe(target);
      }
      await page.goto(
        side === 'source'
          ? root + '/merge/' + draftId + '?pullRequest=' + number
          : root + '/pull-requests?pr=' + number + '&prTab=merge'
      );
      await expect(page).toHaveURL(/\/pull-requests\?pr=\d+/);
      const choice = page.getByRole('radio', {
        name: side === 'source' ? 'Use feature for a' : 'Keep main for a',
      });
      await expect(choice).toBeVisible();
      const [saved] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith('/pull-requests/' + number + '/merge-review') &&
            r.request().method() === 'PATCH'
        ),
        choice.check(),
      ]);
      expect(saved.status()).toBe(200);
      await page.reload();
      await expect(choice).toBeChecked();
      expect(await mainHead()).toBe(target);
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith('/pull-requests/' + number + '/merge') &&
            r.request().method() === 'POST'
        ),
        page.getByRole('button', { name: 'Merge PR' }).click(),
      ]);
      expect(response.status()).toBe(200);
      const merged = (await (await request.get(prUrl)).json()).data;
      expect(merged.status).toBe('merged');
      const hash = merged.merge_commit_id;
      expect(await mainHead()).toBe(hash);
      const commit = await read(hash);
      expect(commit.parents).toEqual([target, source]);
      expect(commit.content.trees[0].slots).toEqual({ a: side === 'source' ? 2 : 3, b: 9 });
    } finally {
      await cleanupProject(request, projectId);
    }
  });
}
