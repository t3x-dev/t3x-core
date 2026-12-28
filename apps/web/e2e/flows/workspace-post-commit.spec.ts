import type { APIRequestContext } from '@playwright/test';
import { deferred } from '../../src/__tests__/hooks/deferred';
import { API_BASE, cleanupProject, createTestBranch } from '../fixtures/api-helpers';
import {
  WORKSPACE_PRD,
  type WorkspaceChange,
  createRenewedWorkspaceFixture,
  prepareWorkspaceChange,
  readWorkspace,
  saveWorkspaceChange,
} from '../fixtures/renewed-workspace';
import { expect, test } from '../fixtures/test';
import { openWorkspaceTool } from '../fixtures/workspace-tools';

async function commitWorkspaceChange(
  request: APIRequestContext,
  input: WorkspaceChange
): Promise<string> {
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const view = await prepareWorkspaceChange(request, input);
  const decision = await request.post(
    `${API_BASE}/projects/${input.projectId}/transitions/${view.transition_id}/decisions`,
    {
      data: {
        request_id: `decision-${token}`,
        outcome: 'accepted',
        precondition: view.precondition,
      },
    }
  );
  if (!decision.ok()) {
    throw new Error(`${await decision.text()}\nReview: ${JSON.stringify(view, null, 2)}`);
  }
  const decisionData = (await decision.json()).data;
  const committed = await request.post(
    `${API_BASE}/projects/${input.projectId}/transitions/${view.transition_id}/commits`,
    {
      data: {
        request_id: `commit-${token}`,
        decision_digest: decisionData.decision_digest,
        expected_head: input.expectedHead,
      },
    }
  );
  expect(committed.ok(), await committed.text()).toBe(true);
  return (await committed.json()).data.commit_digest as string;
}

test('post-commit: accepted change renews the main Workspace from the committed baseline', async ({
  page,
  request,
}) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'continue');
  try {
    const workspace = await readWorkspace(request, fixture);
    expect(workspace.status).toBe('draft');
    expect(workspace.baseCommitHash).toBe(fixture.commitHash);
    expect(workspace.lastCommitHash).toBe(fixture.commitHash);
    expect(workspace.authoringLedger.compositionRevision).toBe(0);

    await page.goto(
      `${fixture.repoPath}/workspaces?workspace=${encodeURIComponent(fixture.workspaceId)}`
    );
    await expect(page.getByRole('region', { name: 'Workspace detail' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
    await expect(page.getByRole('tablist', { name: 'Workspace stage' })).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Post-commit actions' })).toHaveCount(0);

    await page.goto(`${fixture.repoPath}?view=overview&commit=${encodeURIComponent(fixture.commitHash)}`);
    const index = page.getByRole('region', { name: 'Committed State' });
    await index.getByRole('button', { name: /^Summary/ }).click();
    await index.getByRole('button', { name: 'Open summary in Structure' }).click();
    await expect(
      page.getByRole('region', { name: 'State structure rows' })
        .getByText(WORKSPACE_PRD.title, { exact: true })
    ).toBeVisible();
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('post-commit: a new branch inherits the committed head and gets its own Workspace', async ({
  page,
  request,
}) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'branch');
  const branchName = `feature/post-commit-${Date.now().toString(36)}`;
  try {
    await createTestBranch(request, fixture.projectId, branchName, { parentBranch: 'main' });
    const workspaceId = `workspace_branch:${encodeURIComponent(branchName)}`;
    const response = await request.get(
      `${API_BASE}/projects/${fixture.projectId}/workspaces/${encodeURIComponent(workspaceId)}`
    );
    expect(response.ok(), await response.text()).toBe(true);
    const workspace = (await response.json()).data.workspace;
    expect(workspace.status).toBe('draft');
    expect(workspace.baseCommitHash).toBe(fixture.commitHash);
    expect(workspace.targetBranch).toBe(branchName);

    await page.goto(
      `${fixture.repoPath}/workspaces?branch=${encodeURIComponent(branchName)}&workspace=${encodeURIComponent(workspaceId)}`
    );
    await expect(page.getByText(`Branch workspace: ${branchName}`).first()).toBeVisible();
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('post-commit: exact committed State export remains stable after Workspace renewal', async ({
  request,
}) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'export');
  try {
    const endpoint = `${API_BASE}/commits/${encodeURIComponent(fixture.commitHash)}/export?project_id=${fixture.projectId}&format=yaml`;
    const first = await request.get(endpoint);
    const second = await request.get(endpoint);
    expect(first.ok(), await first.text()).toBe(true);
    expect(second.ok(), await second.text()).toBe(true);
    expect((await second.json()).data.content).toBe((await first.json()).data.content);
    expect((await readWorkspace(request, fixture)).baseCommitHash).toBe(fixture.commitHash);
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

test('post-commit: historical State creates an isolated branch Workspace pinned to that version', async ({
  page,
  request,
}) => {
  const fixture = await createRenewedWorkspaceFixture(request, 'historical continuation');
  const historicalCommit = fixture.commitHash;
  const branchName = `restore/old-version-${Date.now().toString(36)}`;
  try {
    const latestMainCommit = await commitWorkspaceChange(request, {
      projectId: fixture.projectId,
      workspaceId: fixture.workspaceId,
      expectedHead: historicalCommit,
      path: 'prd.summary.outcome',
      value: 'The main branch moved beyond the historical version.',
    });
    expect(latestMainCommit).not.toBe(historicalCommit);

    await page.goto(
      `${fixture.repoPath}?view=overview&commit=${encodeURIComponent(historicalCommit)}&branch=main`
    );
    await expect(page.getByRole('region', { name: 'Committed State' })).toBeVisible();
    await page.getByRole('button', { name: /Switch branches\/tags, current branch main/ }).click();
    await page.getByPlaceholder('Find or create branch').fill(branchName);
    await page
      .getByRole('menuitem', {
        name: `Create branch ${branchName} from commit hash:${historicalCommit.replace('sha256:', '').slice(0, 7)}`,
      })
      .click();
    await expect(page).toHaveURL(
      (url) => url.pathname.endsWith(`/branches/${encodeURIComponent(branchName)}/workspace-shell`)
    );

    const branchWorkspaceId = `workspace_branch:${encodeURIComponent(branchName)}`;
    const branchWorkspaceResponse = await request.get(
      `${API_BASE}/projects/${fixture.projectId}/workspaces/${encodeURIComponent(branchWorkspaceId)}`
    );
    expect(branchWorkspaceResponse.ok(), await branchWorkspaceResponse.text()).toBe(true);
    const branchWorkspace = (await branchWorkspaceResponse.json()).data.workspace;
    expect(branchWorkspace.baseCommitHash).toBe(historicalCommit);
    expect(branchWorkspace.targetBranch).toBe(branchName);

    const restoredCommit = await commitWorkspaceChange(request, {
      projectId: fixture.projectId,
      workspaceId: branchWorkspaceId,
      expectedHead: historicalCommit,
      path: 'prd.summary.outcome',
      value: 'The historical version continued independently.',
    });
    const branchesResponse = await request.get(
      `${API_BASE}/branches?project_id=${fixture.projectId}`
    );
    expect(branchesResponse.ok(), await branchesResponse.text()).toBe(true);
    const branches = (await branchesResponse.json()).data.branches as Array<{
      name: string;
      head_commit_hash: string | null;
    }>;
    expect(branches.find((branch) => branch.name === 'main')?.head_commit_hash).toBe(
      latestMainCommit
    );
    expect(branches.find((branch) => branch.name === branchName)?.head_commit_hash).toBe(
      restoredCommit
    );

    const historicalExport = await request.get(
      `${API_BASE}/commits/${encodeURIComponent(historicalCommit)}/export?project_id=${fixture.projectId}&format=yaml`
    );
    expect(historicalExport.ok(), await historicalExport.text()).toBe(true);
    expect((await historicalExport.json()).data.content).toContain('Post-commit workspace smoke');
  } finally {
    await cleanupProject(request, fixture.projectId);
  }
});

for (const outcome of ['accepted', 'rejected'] as const) {
  test(`inline Review: ${outcome} records one decision for the inspected snapshot`, async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(60_000);
    const fixture = await createRenewedWorkspaceFixture(request, 'inline ' + outcome);
    const title = 'Continue with the inspected title';
    try {
      const { endpoint } = await saveWorkspaceChange(request, {
        ...fixture,
        expectedHead: fixture.commitHash,
        path: 'prd/title',
        value: title,
      });
      const writes: string[] = [];
      page.on('request', (r) => {
        if (r.method() === 'POST' && /\/(authoring\/reviews|transition\/decide)$/.test(r.url()))
          writes.push(new URL(r.url()).pathname);
      });
      await page.setViewportSize({ width: 1087, height: 850 });
      await page.goto(fixture.repoPath + '/branches/main/workspaces');
      const prepare = page.getByRole('button', { name: 'Review changes', exact: true });
      await expect(prepare).toBeEnabled();
      const [pinned] = await Promise.all([
        page.waitForResponse((r) => /\/transition\/review-snapshots\/rvs_[^?]+$/.test(r.url())),
        prepare.click(),
      ]);
      expect(pinned.ok(), await pinned.text()).toBe(true);
      const fixed = (await pinned.json()).data;
      expect(fixed.snapshot.review.precondition.refHead).toBe(fixture.commitHash);
      expect(fixed.schema_review.draftContent.prd.title).toBe(title);
      const fields = page.getByRole('list', { name: 'Content changes' });
      const change = fields.getByRole('button', { name: 'Inspect prd/title' });
      const changedField = fields.getByRole('listitem').filter({
        has: page.getByRole('button', { name: 'Inspect prd/title' }),
      });
      await expect(changedField).toContainText(WORKSPACE_PRD.title);
      await expect(changedField).toContainText(title);
      await expect(change).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('textbox', { name: 'Workspace instruction' })).toBeVisible();
      const approve = page.getByRole('button', { name: 'Approve and commit', exact: true });
      await expect(approve).toBeEnabled();
      if (outcome === 'accepted') {
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(change).toBeInViewport({ ratio: 1 });
        await expect(approve).toBeInViewport({ ratio: 1 });
        await page.screenshot({
          path: testInfo.outputPath('inline-review.png'),
          animations: 'disabled',
        });
        // Both events hit the same mounted action before the server can reply.
        await approve.evaluate((button) => {
          (button as HTMLButtonElement).click();
          (button as HTMLButtonElement).click();
        });
        await expect(page.getByRole('link', { name: 'View commit in History' })).toBeVisible();
        await expect(page.getByRole('link', { name: /View State/i })).toHaveCount(0);
      } else {
        // Lose only the receipt after the real write, then recover from the original Transition.
        await page.route('**/transition/decide', async (route) => {
          const response = await route.fetch();
          expect(response.ok(), await response.text()).toBe(true);
          await route.abort('failed');
        });
        await page.getByRole('button', { name: 'More actions' }).press('Enter');
        await expect(
          page.getByText(/keeps an audit record and leaves the branch unchanged/)
        ).toBeVisible();
        await page.getByRole('menuitem', { name: 'Reject change' }).press('Enter');
        await expect(page.getByText(/records the rejection|Rejected\. The Draft/)).toBeVisible();
        await expect(page.getByRole('button', { name: 'Retry original decision' })).toHaveCount(0);
      }
      const get = async (suffix: string) => {
        const read = await request.get(endpoint + '/transition/review-snapshots/' + suffix);
        expect(read.ok(), await read.text()).toBe(true);
        return (await read.json()).data;
      };
      const original = await get(fixed.snapshot_id);
      const result = await get('latest?transition_id=' + encodeURIComponent(fixed.transition_id));
      expect(original.snapshot_digest).toBe(fixed.snapshot_digest);
      expect(original.snapshot).toEqual(fixed.snapshot);
      expect(result.transition_id).toBe(fixed.transition_id);
      expect(result.review_digest).toBe(fixed.review_digest);
      expect(result.snapshot.objects.result.digest).toBe(fixed.snapshot.objects.result.digest);
      expect(result.snapshot.transition.decision.outcome).toBe(outcome);
      const commit = result.snapshot.objects.commit?.digest ?? null;
      const workspace = await readWorkspace(request, fixture);
      if (outcome === 'accepted') {
        expect(commit).toMatch(/^sha256:[a-f0-9]{64}$/);
        expect(workspace.baseCommitHash).toBe(commit);
        await expect(page.getByTitle(commit, { exact: true }).first()).toBeVisible();
        await page.getByRole('link', { name: 'View commit in History' }).click();
        const historyLink = page.getByRole('link', { name: 'View original review' });
        await expect(historyLink).toBeVisible();
        const historyPath = new URL(page.url()).pathname;
        const inventory: string[] = [];
        page.on('request', (request) => {
          const path = new URL(request.url()).pathname;
          if (path.endsWith('/workspaces')) inventory.push(path);
        });
        await historyLink.click();
        await expect(page).toHaveURL((url) =>
          url.pathname.endsWith('/reviews/' + original.address_number)
        );
        const committedField = page
          .getByRole('listitem')
          .filter({ has: page.getByRole('button', { name: 'Inspect prd/title' }) });
        await expect(committedField).toContainText(title);
        await expect(page.getByTitle(commit, { exact: true }).first()).toBeVisible();
        await expect(approve).toHaveCount(0);
        // Returning focus must not restart an earlier live Workspace subscription.
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await Promise.all([
          page.waitForResponse((response) =>
            response.url().endsWith('/transition/review-snapshots/' + original.snapshot_id)
          ),
          page.getByRole('button', { name: 'Refresh', exact: true }).click(),
        ]);
        expect(inventory).toEqual([]);
        await page.getByRole('link', { name: 'Back to source' }).click();
        await expect(page).toHaveURL((url) => url.pathname === historyPath);
        await expect(historyLink).toHaveAttribute(
          'href',
          new RegExp('/reviews/' + original.address_number + '[?]')
        );
      } else {
        expect(commit).toBeNull();
        expect(workspace.baseCommitHash).toBe(fixture.commitHash);
      }
      expect(writes.filter((path) => path.endsWith('/authoring/reviews'))).toHaveLength(1);
      expect(writes.filter((path) => path.endsWith('/transition/decide'))).toHaveLength(1);
      await testInfo.attach('review-readback', {
        contentType: 'application/json',
        body: JSON.stringify(
          {
            outcome,
            original: original.snapshot_id,
            digest: original.snapshot_digest,
            reviewDigest: result.review_digest,
            transition: result.transition_id,
            result: result.snapshot_id,
            from: fixture.commitHash,
            commit,
            workspaceBase: workspace.baseCommitHash,
            writes,
          },
          null,
          2
        ),
      });
    } finally {
      await cleanupProject(request, fixture.projectId);
    }
  });
}

test('inline Review: preserve the chat on back and forward, resolve only the pinned snapshot on direct visits', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(75000);
  const fixture = await createRenewedWorkspaceFixture(request, 'navigation');
  const title = 'Inspected Version A';
  const direct = await page.context().newPage();
  const denied: string[] = [];
  const fixedReads: string[] = [];
  const writes: string[] = [];
  const record = (r: import('@playwright/test').Request) => {
    const path = new URL(r.url()).pathname;
    if (!path.startsWith('/api/')) return;
    if (r.method() !== 'GET' && r.method() !== 'HEAD') writes.push(path);
    if (path.includes('/transition/review-snapshots/')) {
      if (!path.endsWith('/latest')) fixedReads.push(path.split('/').at(-1)!);
    } else if (/\/(workspaces|schema-studio|authoring|conversations|materials)(\/|$)/.test(path))
      denied.push(path);
  };
  direct.on('request', record);
  try {
    const prepared = await prepareWorkspaceChange(request, {
      ...fixture,
      expectedHead: fixture.commitHash,
      path: 'prd/title',
      value: title,
    });
    const latest = await request.get(
      `${API_BASE}/projects/${fixture.projectId}/workspaces/${encodeURIComponent(fixture.workspaceId)}/transition/review-snapshots/latest?transition_id=${prepared.transition_id}`
    );
    expect(latest.ok(), await latest.text()).toBe(true);
    const id = (await latest.json()).data.snapshot_id;
    const start = fixture.repoPath + '/branches/main/workspaces';
    await page.goto(start);
    const chat = page.getByRole('textbox', { name: 'Workspace instruction' });
    await chat.fill('Unsent note');
    await page.getByRole('button', { name: 'Open review', exact: true }).click();
    const inspect = page.getByRole('button', { name: 'Inspect prd/title' });
    await expect(inspect).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open review', exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/\/reviews\/\d+\?reviewPane=changes$/);
    const exact = page.url();
    await page.getByRole('button', { name: /^Details Full tree/ }).click();
    await page.getByRole('button', { name: 'YAML', exact: true }).click();
    await expect(page).toHaveURL(/reviewPane=yaml$/);
    await expect(chat).toHaveValue('Unsent note');
    await page.getByRole('button', { name: 'Structure', exact: true }).click();
    await page.getByRole('button', { name: /^Details Full tree/ }).click();
    await expect(page).toHaveURL(exact);
    const number = new URL(exact).pathname.split('/').at(-1)!;
    await expect(chat).toHaveValue('Unsent note');
    await page.goBack();
    await expect(page).toHaveURL((url) => url.pathname.toLowerCase() === start);
    await expect(inspect).not.toBeVisible();
    await expect(page.getByRole('button', { name: 'Open review', exact: true })).toBeEnabled();
    await expect(chat).toHaveValue('Unsent note');
    await page.goForward();
    await expect(page).toHaveURL(exact);
    await expect(inspect).toBeVisible();
    await page.getByRole('button', { name: 'Edit draft', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname.toLowerCase() === start);
    await expect(page.getByRole('tab', { name: 'Changes', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(chat).toHaveValue('Unsent note');
    await page.goBack();
    await expect(inspect).toBeVisible();
    await expect(chat).toHaveValue('Unsent note');

    const ws = encodeURIComponent(fixture.workspaceId);
    const legacy = fixture.repoPath + '/workspaces?workspace=' + ws + '&reviewSnapshot=' + id;
    const directInspect = direct.getByRole('button', { name: 'Inspect prd/title' });
    for (const url of [
      exact,
      legacy,
      fixture.repoPath + '/changes/' + ws + '/' + id + '#evidence',
    ]) {
      await direct.goto(url);
      await expect(direct).toHaveURL((u) => u.pathname.endsWith('/reviews/' + number));
      await expect(directInspect).toBeVisible();
      await expect(direct.getByRole('textbox', { name: 'Workspace instruction' })).toHaveCount(0);
      if (url.includes('#')) expect(new URL(direct.url()).hash).toBe('#evidence');
    }
    await direct.reload();
    await expect(directInspect).toBeVisible();
    expect(fixedReads.length).toBeGreaterThanOrEqual(4);
    expect([...new Set(fixedReads)]).toEqual([id]);
    await direct.goto(legacy + '&reviewPane=checks');
    await expect(direct).toHaveURL((u) => u.pathname.endsWith('/checks/review-' + number));
    await direct.getByRole('link', { name: 'Back to Review #' + number }).click();
    await expect(direct).toHaveURL((u) => u.pathname.endsWith('/reviews/' + number));
    await expect(directInspect).toBeVisible();
    await direct.goto(fixture.repoPath + '/reviews/' + number + '?reviewPane=checks');
    await expect(direct).toHaveURL((u) => u.pathname.endsWith('/checks/review-' + number));
    await direct.getByRole('link', { name: 'Open Review snapshot' }).click();
    await expect(directInspect).toBeVisible();
    await direct.getByRole('link', { name: 'Back to Run' }).click();
    await expect(direct).toHaveURL((u) => u.pathname.endsWith('/checks/review-' + number));
    expect([...new Set(fixedReads)]).toEqual([id]);
    await direct.goto(
      fixture.repoPath + '/branches/main/workspaces?workspace=' + ws + '&reviewSnapshot='
    );
    await expect(direct.getByText(/Invalid fixed Review address/)).toBeVisible();
    await direct.goto(fixture.repoPath + '/workspaces?reviewSnapshot=' + id);
    await expect(direct.getByText(/Workspace ID is required/)).toBeVisible();
    await direct.goto(fixture.repoPath + '/reviews/999999999999');
    await expect(direct.getByText(/not found|unavailable/i).first()).toBeVisible();
    expect(denied).toEqual([]);
    expect(writes).toEqual([]);
    await testInfo.attach('review-navigation', {
      contentType: 'application/json',
      body: JSON.stringify({ number, id, fixedReads, privateReads: denied, writes }, null, 2),
    });
  } finally {
    await direct.close();
    await cleanupProject(request, fixture.projectId);
  }
});

for (const order of ['commit before State', 'State before commit'] as const) {
  test(`post-commit: ${order} discovers the approved title through branch navigation`, async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(60_000);
    const fixture = await createRenewedWorkspaceFixture(request, order);
    const newTitle = 'Approved title for the next iteration';
    const gate = deferred<void>();
    try {
      await prepareWorkspaceChange(request, {
        ...fixture,
        expectedHead: fixture.commitHash,
        path: 'prd/title',
        value: newTitle,
      });
      const [heads] = await Promise.all([
        page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.pathname.endsWith('/api/v1/branches') && url.searchParams.get('project_id') === fixture.projectId;
        }),
        page.goto(`${fixture.repoPath}/branches/main/workspaces`),
      ]);
      const { branches } = (await heads.json()).data;
      const main = branches.find((branch: { name: string }) => branch.name === 'main');
      expect(main?.head_commit_hash).toBe(fixture.commitHash);
      await openWorkspaceTool(page, 'Draft preview');
      await page.getByRole('link', { name: 'Open review', exact: true }).click();
      await expect(page).toHaveURL(/\/reviews\/\d+(?:\?|$)/);
      const fixedReviewUrl = page.url();
      const approve = page.getByRole('button', { name: 'Approve and commit', exact: true });
      await expect(approve).toBeEnabled();
      let writes = 0;
      const documentRequests: string[] = [];
      page.on('request', (r) => {
        if (r.isNavigationRequest() && r.frame() === page.mainFrame()) documentRequests.push(r.url());
        if (r.url().endsWith('/transition/decide') && r.method() === 'POST') writes++;
      });
      // Delay only transport. The real server creates the commit and supplies both HEADs.
      const heldRoute = order === 'State before commit' ? '**/transition/decide' : '**/api/v1/branches?*';
      await page.route(heldRoute, async (route) => {
        await gate.promise;
        await route.continue();
      });
      const waitForDecision = () => page.waitForResponse((r) => r.url().endsWith('/transition/decide'));
      if (order === 'State before commit') {
        await approve.click();
        await expect.poll(() => writes).toBe(1);
      } else {
        const [decision] = await Promise.all([waitForDecision(), approve.click()]);
        expect(decision.ok()).toBe(true);
        await expect(page.getByRole('link', { name: 'View commit in History' })).toBeVisible();
        await expect(page.getByRole('link', { name: /View State/i })).toHaveCount(0);
      }
      await expect(page).toHaveURL(fixedReviewUrl);
      await page.getByRole('link', { name: 'State', exact: true }).click();
      await expect(page).toHaveURL((url) => url.pathname.toLowerCase() === fixture.repoPath);
      await page.getByRole('tab', { name: 'Structure', exact: true }).click();
      const fields = page.getByRole('region', { name: 'State structure rows' });
      if (order === 'State before commit') {
        await expect(fields.getByText(WORKSPACE_PRD.title, { exact: true })).toBeVisible();
        const [decision] = await Promise.all([waitForDecision(), gate.resolve()]);
        expect(decision.ok()).toBe(true);
        const latest = page.getByRole('button', { name: 'View latest', exact: true });
        await expect(latest).toBeVisible();
        await expect(fields.getByText(WORKSPACE_PRD.title, { exact: true })).toBeVisible();
        await page.screenshot({
          path: testInfo.outputPath('newer-commit-with-original-title.png'),
          animations: 'disabled',
        });
        await latest.click();
      } else {
        await expect(fields.getByText(WORKSPACE_PRD.title, { exact: true })).not.toBeVisible();
        gate.resolve();
      }
      await expect(fields.getByText(newTitle, { exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('approved-title-in-structure.png'), animations: 'disabled' });
      await page.getByRole('tab', { name: 'Overview', exact: true }).click();
      const index = page.getByRole('region', { name: 'Committed State' });
      await expect(index.getByText(newTitle, { exact: true })).toBeVisible();
      await index.getByRole('button', { name: /^Summary/ }).click();
      await index.getByRole('button', { name: 'Open summary in Structure' }).click();
      await expect(fields.getByText(newTitle, { exact: true })).toBeVisible();
      expect(documentRequests).toEqual([]);
      expect(writes).toBe(1);

      if (order === 'commit before State') {
        // A subsequent commit moves main while the original Review and its result remain addressable.
        const approvedHead = (await readWorkspace(request, fixture)).baseCommitHash;
        const laterTitle = 'Branch title from a later iteration';
        const laterHead = await commitWorkspaceChange(request, {
          ...fixture,
          expectedHead: approvedHead,
          path: 'prd/title',
          value: laterTitle,
        });
        expect(laterHead).not.toBe(approvedHead);
        await page.goto(fixedReviewUrl);
        await expect(page.getByTitle(approvedHead, { exact: true }).first()).toBeVisible();
        await expect(page.getByRole('link', { name: /View State/i })).toHaveCount(0);
        await page.goto(
          `${fixture.repoPath}?view=overview&commit=${encodeURIComponent(approvedHead)}&branch=main`
        );
        await page.getByRole('tab', { name: 'Structure', exact: true }).click();
        await expect(fields.getByText(newTitle, { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'View latest', exact: true }).click();
        await expect(fields.getByText(laterTitle, { exact: true })).toBeVisible();
      }
    } finally {
      gate.resolve();
      await cleanupProject(request, fixture.projectId);
    }
  });
}
