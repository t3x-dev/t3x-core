import {
  API_BASE,
  cleanupProject,
  createTestCommitFromTrees,
  createTestProject,
  listTestBranches,
} from '../fixtures/api-helpers';
import { expect, test } from '../fixtures/test';

for (const side of ['source', 'target'] as const) {
  test(
    'only PR review publishes a cross-branch merge: ' + side,
    async ({ page, request, browser }, testInfo) => {
      const { projectId, name } = await createTestProject(
        request,
        'pr-merge-' + side + '-' + Date.now()
      );
      const root = `/${process.env.T3X_E2E_NAMESPACE || 't3x-dev'}/${name}`;
      const prApi = API_BASE + '/projects/' + projectId + '/pull-requests';
      const write = (branch: string, a: number, b: number, parent?: string) =>
        createTestCommitFromTrees(
          request,
          projectId,
          [{ key: 'r', slots: { a, b }, children: [] }],
          {
            branch,
            message: branch + ' edit ' + a,
            ...(parent ? { expectedHead: parent } : {}),
          }
        );
      const read = async (hash: string) => {
        const response = await request.get(
          API_BASE + '/commits/' + encodeURIComponent(hash) + '?project_id=' + projectId
        );
        expect(response.ok()).toBeTruthy();
        return (await response.json()).data.commit;
      };
      const mainHead = async () =>
        (await listTestBranches(request, projectId)).find((b) => b.name === 'main')
          ?.head_commit_hash;
      try {
        const base = await write('main', 1, 0);
        const source = await write('feature', 2, 0, base);
        const target = await write('main', 3, 9, base);
        expect((await read(source)).parents).toEqual([base]);
        expect((await read(target)).parents).toEqual([base]);
        expect(await mainHead()).toBe(target);
        if (side === 'source') {
          await page.goto(root + '/branches/feature/history');
          const featureCommit = page.locator(`[data-item-id="${source}"]`);
          await expect(featureCommit).toContainText('feature edit 2');
          await expect(page.getByRole('region', { name: 'Selected commit' })).toContainText('feature edit 2');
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
          await expect(page.getByRole('button', { name: 'Use change: r.a' })).toBeVisible();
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
        await page.getByRole('tab', { name: 'Changes', exact: true }).click();
        const choice = page.getByRole('button', {
          name: side === 'source' ? 'Use change: r.a' : 'Keep main: r.a',
        });
        await expect(choice).toBeVisible();
        if (side === 'source') {
          // Two independent review sessions load the same revision before either writes.
          const peer = await browser.newPage();
          try {
            await peer.goto(page.url());
            await peer.getByRole('tab', { name: 'Changes', exact: true }).click();
            const second = peer.getByRole('button', { name: 'Keep main: r.a' });
            await second.click();
            await expect(peer.getByText('Decisions saved', { exact: true })).toBeVisible();
            const current = (await (await request.get(prUrl + '/merge-review')).json()).data;
            const [collision] = await Promise.all([
              page.waitForResponse(
                (r) => r.url().endsWith('/merge-review') && r.request().method() === 'PATCH'
              ),
              choice.click(),
            ]);
            expect(collision.status()).toBe(409);
            expect((await collision.json()).error.code).toBe('DECISION_REVISION_CONFLICT');
            await expect(page.getByRole('button', { name: 'Merge PR' })).toBeDisabled();
            await page.getByRole('button', { name: 'Compare saved decisions' }).click();
            const useSaved = page.getByRole('button', { name: 'Load saved choices' });
            await expect(useSaved).toBeVisible();
            await page.screenshot({
              path: testInfo.outputPath('prconflict-compare.png'),
              animations: 'disabled',
            });
            await useSaved.click();
            await expect(page.getByRole('button', { name: 'Keep main: r.a' })).toHaveAttribute('aria-pressed', 'true');
            await page.getByText('Previous local choices · reference only').click();
            await page.screenshot({
              path: testInfo.outputPath('prconflict-reloaded.png'),
              animations: 'disabled',
            });
            const after = (await (await request.get(prUrl + '/merge-review')).json()).data;
            expect(after.decision_revision).toBe(current.decision_revision);
            expect(after.decisions).toEqual(current.decisions);
            expect(await mainHead()).toBe(target);
          } finally {
            await peer.close();
          }
        }
        const [saved] = await Promise.all([
          page.waitForResponse(
            (r) =>
              r.url().endsWith('/pull-requests/' + number + '/merge-review') &&
              r.request().method() === 'PATCH'
          ),
          choice.click(),
        ]);
        expect(saved.status()).toBe(200);
        if (side === 'source') {
          await page.getByRole('tab', { name: 'Checks' }).click();
          const [checked] = await Promise.all([
            page.waitForResponse(
              (r) => r.url().endsWith('/checks/rerun') && r.request().method() === 'POST'
            ),
            page.getByRole('button', { name: 'Rerun readiness' }).click(),
          ]);
          expect(checked.status()).toBe(200);
          expect((await checked.json()).data.status).toBe('ready');
          await page.getByRole('tab', { name: 'Changes' }).click();
          await expect(choice).toHaveAttribute('aria-pressed', 'true');
          await expect(page.getByRole('button', { name: 'Merge PR' })).toBeEnabled();
          await page.screenshot({
            path: testInfo.outputPath('prconflict-checked.png'),
            animations: 'disabled',
          });
        }
        await page.reload();
        await expect(choice).toHaveAttribute('aria-pressed', 'true');
        expect(await mainHead()).toBe(target);
        const merge = page.getByRole('button', { name: 'Merge PR' });
        const confirm = page.getByRole('button', { name: 'Confirm merge' });
        const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
        const capture = (label: string) =>
          page.screenshot({
            path: testInfo.outputPath('prfinish-' + side + '-' + label + '.png'),
            animations: 'disabled',
          });
        await expect(merge).toBeEnabled();
        const anchor = await merge.boundingBox();
        await merge.click();
        await expect(confirm).toBeEnabled();
        expect(await cancel.boundingBox()).toEqual(anchor);
        await capture('confirm');
        await cancel.click();
        await expect(merge).toBeEnabled();
        expect(await mainHead()).toBe(target);
        await merge.click();
        await expect(confirm).toBeEnabled();
        if (side === 'target') {
          // The user is looking at the final summary when a peer changes a decision.
          const review = (await (await request.get(prUrl + '/merge-review')).json()).data;
          const changed = await request.patch(prUrl + '/merge-review', {
            data: {
              draft_id: review.draft_id,
              expected_decision_revision: review.decision_revision,
              decisions: { ...review.decisions, conflictResolutions: { r: 'source' } },
            },
          });
          expect(changed.status()).toBe(200);
          const [denied] = await Promise.all([
            page.waitForResponse(
              (r) =>
                r.url().endsWith('/pull-requests/' + number + '/merge') &&
                r.request().method() === 'POST'
            ),
            confirm.click(),
          ]);
          expect(denied.status()).toBe(409);
          expect((await denied.json()).error.code).toBe('PULL_REQUEST_EXPECTATION_MISMATCH');
          await expect(page.getByRole('button', { name: 'Refresh PR' })).toBeVisible();
          await expect(merge).toBeDisabled();
          await capture('changed');
          expect(await mainHead()).toBe(target);
          await page.getByRole('button', { name: 'Refresh PR' }).click();
          await expect(page.getByRole('button', { name: 'Use change: r.a' })).toHaveAttribute('aria-pressed', 'true');
          await choice.click();
          await expect(page.getByText('Decisions saved', { exact: true })).toBeVisible();
          await merge.click();
          await expect(confirm).toBeEnabled();
        }
        const [response] = await Promise.all([
          page.waitForResponse(
            (r) =>
              r.url().endsWith('/pull-requests/' + number + '/merge') &&
              r.request().method() === 'POST'
          ),
          confirm.click(),
        ]);
        expect(response.status()).toBe(200);
        const merged = (await (await request.get(prUrl)).json()).data;
        expect(merged.status).toBe('merged');
        const hash = merged.merge_commit_id;
        expect(await mainHead()).toBe(hash);
        const commit = await read(hash);
        expect(commit.parents).toEqual([target, source]);
        expect(commit.content.trees[0].slots).toEqual({ a: side === 'source' ? 2 : 3, b: 9 });
        const resultLink = page.getByRole('link', { name: /Result commit/ });
        await expect(resultLink).toHaveAttribute('title', hash);
        await expect(page).toHaveURL((u) => !u.searchParams.has('pr'));
        await expect(page.getByRole('list', { name: 'Pull requests' })).toBeVisible();
        await capture('receipt');
        await page.getByRole('button', { name: 'View PR #' + number, exact: true }).click();
        await page.getByRole('tab', { name: 'Overview' }).click();
        await expect(resultLink).toHaveAttribute('title', hash);
        await expect(merge).toHaveCount(0);
        await capture('merged');
        const short = hash.replace('sha256:', '').slice(0, 7);
        await resultLink.click();
        await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible();
        await expect(page).toHaveURL((url) => url.pathname === root + '/history/' + commit.address_number);
        const pinned = page
          .getByRole('region', { name: 'Selected commit' })
          .getByRole('link', { name: 'View State at ' + short });
        await expect(pinned).toBeVisible();
        await capture('history');
        await page.getByRole('button', { name: 'Back to pull request' }).click();
        await expect(page).toHaveURL(
          (u) =>
            u.pathname === root + '/pull-requests' &&
            u.searchParams.get('pr') === String(number) &&
            u.searchParams.get('prTab') === 'overview'
        );
        await expect(resultLink).toHaveAttribute('title', hash);
        await resultLink.click();
        await expect(pinned).toBeVisible();
        await pinned.click();
        await expect(
          page.getByRole('region', { name: 'State structure', exact: true })
        ).toBeVisible();
        await expect(
          page.getByRole('link', { name: 'View commit ' + hash, exact: true })
        ).toContainText(short);
        await capture('state');
        if (side === 'target') {
          await page.getByRole('link', { name: 'Back to History' }).click();
          await page.getByRole('button', { name: 'Back to pull request' }).click();
          await page.getByRole('tab', { name: 'Overview', exact: true }).click();
          const trail = page.getByRole('region', { name: 'Conversation' });
          await trail.getByRole('button', { name: /automatic events?$/ }).click();
          const rows = trail.getByRole('listitem');
          await expect(rows).toHaveCount(merged.activity.length);
          const entries = merged.activity as {
            id: string;
            type: string;
            actor_id: string;
            details?: Record<string, unknown>;
          }[];
          for (const [index, item] of entries.entries()) {
            await expect(rows.nth(index)).toHaveAttribute(
              'id',
              'pr-event-' + encodeURIComponent(item.id)
            );
            // The reader's own work says "You", never the stored account id.
            await expect(rows.nth(index)).toContainText(
              item.actor_id === 'human:local-user' ? 'You' : item.actor_id
            );
          }
          const finish = entries.find((event) => event.type === 'merged')!;
          expect(finish.details).toMatchObject({
            source_commit_id: source,
            target_commit_id: target,
            merge_commit_id: hash,
          });
          const row = rows.filter({
            has: page.getByRole('heading', { name: 'Merged', exact: true }),
          });
          const result = row.getByRole('link', { name: /View result commit/ });
          await expect(result).toHaveAttribute('title', hash);
          await expect(row.getByRole('link', { name: /View source/ })).toHaveAttribute(
            'title',
            source
          );
          await expect(row.getByRole('link', { name: /View target/ })).toHaveAttribute(
            'title',
            target
          );
          await capture('sequence');
          await row.getByText(/recorded choice/).click();
          await expect(row.getByText('Not used', { exact: true })).toBeVisible();
          await capture('decisions');
          await row.getByTitle('View exact audit facts').click();
          await expect(row.locator('pre')).toContainText(hash);
          await expect(result).toHaveAttribute('href', /choices.*facts/);
          await capture('facts');
          await result.click();
          await expect(pinned).toBeVisible();
          await capture('result');
          await page.getByRole('button', { name: 'Back to pull request' }).click();
          await expect(row).toBeFocused();
          await expect(row.getByRole('definition').first()).toBeVisible();
          await expect(row.locator('pre')).toBeVisible();
          await expect(result).toHaveAttribute('title', hash);
          await capture('back');
        }
      } finally {
        await cleanupProject(request, projectId);
      }
    }
  );
}
