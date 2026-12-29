import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { waitForRequestBudget } from '../fixtures/api-helpers';
import { openWorkspaceTool } from '../fixtures/workspace-tools';

const authEnabled = process.env.T3X_E2E_AUTH_ENABLED === '1';
const runId = `${Date.now()}-${process.pid}`;
const accountA = {
  username: `collab_a_${runId}`,
  password: 'collab-a-password-123',
  displayName: `Collaboration A ${runId}`,
  namespace: `collab-a-${runId}`,
};
const accountB = {
  username: `collab_b_${runId}`,
  password: 'collab-b-password-123',
  displayName: `Collaboration B ${runId}`,
  namespace: `collab-b-${runId}`,
};

// Source upload and the authoring dialog still live in Classic workspace.
async function openClassicWorkspace(page: Page, branch: string) {
  await page.getByRole('link', { name: 'Classic workspace', exact: true }).click();
  await expect(page).toHaveURL((url) =>
    url.pathname.endsWith(`/branches/${encodeURIComponent(branch)}/workspaces`)
  );
}

// The page creates empty projects and copies examples. This scenario needs product requirements.
async function createProductProject(page: Page, name: string, namespace: string) {
  const status = await page.evaluate(
    async (input) => {
      const send = (path: string, method: string, body: unknown) =>
        fetch(`/api/v1${path}`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      const created = await send('/projects', 'POST', { ...input, starter: 'prd-v1' });
      if (!created.ok) return `${created.status} ${await created.text()}`;
      const { data } = await created.json();
      const me = await (await fetch('/api/v1/auth/me')).json();
      const userId = me.data.user?.id ?? me.data.id;
      const id = `workspace_branch:main:human:${userId}`;
      const saved = await send(
        `/projects/${data.project_id}/workspaces/${encodeURIComponent(id)}`,
        'PATCH',
        {
          workspace: {
            id,
            projectId: data.project_id,
            title: 'Main workspace',
            summary: 'Product requirements',
            status: 'draft',
            updatedAt: new Date().toISOString(),
            baseCommitHash: null,
            targetBranch: 'main',
            sourceBundle: [],
            schemaBindings: [
              {
                rootKey: 'prd',
                canonicalName: 't3x/prd',
                schemaName: 'PRD Schema',
                version: 'v2',
                mode: 'pinned',
              },
            ],
            schemaCandidate: { summary: '', fields: [] },
            schemaReview: { verdict: 'needs_review', summary: '', gaps: [] },
            yopsDraft: { id: `draft:${id}`, operations: [] },
            outputTargets: [],
          },
        }
      );
      return saved.ok ? 'ok' : `${saved.status} ${await saved.text()}`;
    },
    { name, namespace }
  );
  expect(status).toBe('ok');
}

test.describe('two-account browser collaboration', () => {
  test.skip(!authEnabled, 'Run through pnpm e2e:auth with authentication enabled.');

  test('creates, invites, commits, opens a pull request, and merges in the browser', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    // Earlier authenticated scenarios use the same loopback IP as server-side session checks.
    await waitForRequestBudget(request, 'fresh');
    const contextA = await browser.newContext({
      extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.10' },
    });
    const contextB = await browser.newContext({
      extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.11' },
    });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    pageA.setDefaultTimeout(10_000);
    pageB.setDefaultTimeout(10_000);
    const repositoryName = `collab-${runId}`;
    const branchName = `feature/collab-${runId}`;
    const pullRequestTitle = `Merge browser collaboration ${runId}`;
    const changeText =
      'Account B authored and account A merged this browser-tested collaboration change.';

    try {
      await registerAndOnboard(pageA, accountA);
      await registerAndOnboard(pageB, accountB);

      await expect(
        pageA.getByRole('link', { name: 'New project', exact: true }).first()
      ).toBeVisible();
      await createProductProject(pageA, repositoryName, accountA.namespace);
      await pageA.goto(`/${accountA.namespace}/${repositoryName}?view=overview`);
      await pageA.getByRole('link', { name: 'Workspace', exact: true }).click();
      await expect(pageA).toHaveURL((url) => url.pathname.endsWith('/workspace-shell'));
      await openClassicWorkspace(pageA, 'main');
      await pageA.screenshot({
        path: testInfo.outputPath('01-account-a-created-repository.png'),
        fullPage: true,
        animations: 'disabled',
      });

      const initialSourcesButton = pageA.getByRole('button', { name: /Workspace sources/ });
      await initialSourcesButton.press('Enter');
      const initialFileChooser = pageA.waitForEvent('filechooser');
      await pageA.getByRole('menuitem', { name: 'Add source', exact: true }).click();
      await (await initialFileChooser).setFiles({
        name: `prd-starter-evidence-${runId}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'The initial PRD records product collaborators and provides a reviewed baseline for account B.'
        ),
      });
      await expect(
        pageA.getByText(/prd-starter-evidence-.* added as source evidence/)
      ).toBeVisible();

      await openWorkspaceTool(pageA, 'Edit Draft');
      const initialDraftDialog = pageA.getByRole('dialog', { name: 'Edit Workspace Draft' });
      await initialDraftDialog.getByRole('button', { name: 'Edit audience', exact: true }).click();
      await initialDraftDialog
        .getByRole('textbox', { name: 'New value', exact: true })
        .fill('Product collaborators');
      await initialDraftDialog.getByLabel('Comment (optional)').fill('Establish the collaboration baseline');
      const saveInitialDraft = pageA.waitForResponse(
        (response) =>
          /\/workspaces\/[^/]+\/authoring\/actions$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await initialDraftDialog.getByRole('button', { name: 'Save change', exact: true }).click();
      await expect(initialDraftDialog.getByRole('button', { name: 'Edit audience' })).toBeVisible();
      await initialDraftDialog.getByRole('button', { name: 'Close', exact: true }).click();
      expect((await saveInitialDraft).ok()).toBe(true);
      await expect(pageA.getByText(/\d+ unsaved/, { exact: false })).toHaveCount(0);
      await openWorkspaceTool(pageA, 'Draft preview');
      const prepareInitialReview = pageA.waitForResponse(
        (response) =>
          /\/workspaces\/[^/]+\/authoring\/reviews$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await pageA.getByRole('button', { name: 'Review changes', exact: true }).click();
      expect((await prepareInitialReview).ok()).toBe(true);
      const commitInitialReview = pageA.waitForResponse(
        (response) =>
          /\/workspaces\/[^/]+\/transition\/decide$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await pageA.getByRole('button', { name: 'Approve and commit', exact: true }).click();
      expect((await commitInitialReview).ok()).toBe(true);
      await expect(pageA.getByRole('link', { name: 'View in History' })).toBeVisible();

      await pageA.getByRole('link', { name: 'Settings', exact: true }).click();
      await pageA.getByRole('link', { name: 'Access', exact: true }).click();
      const projectAccess = pageA.getByRole('region', { name: 'Project access' });
      await projectAccess.getByRole('button', { name: 'Add people' }).click();
      const addPeople = pageA.getByRole('dialog', { name: 'Add people to this project' });
      await addPeople.getByLabel('Search users').fill(accountB.username.slice(0, -2));
      await addPeople.getByRole('button', { name: new RegExp(accountB.username) }).click();
      const createInvitation = pageA.waitForResponse(
        (response) =>
          /\/api\/v1\/projects\/[^/]+\/invitations$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await addPeople.getByRole('button', { name: `Invite @${accountB.username}` }).click();
      expect((await createInvitation).status()).toBe(201);
      const pendingB = projectAccess.getByRole('button', {
        name: `Revoke invitation for @${accountB.username}`,
      });
      await expect(pendingB).toBeVisible();
      await pageA.reload();
      await expect(pendingB).toBeVisible();
      await pageA.screenshot({
        path: testInfo.outputPath('community-pending.png'),
        animations: 'disabled',
      });
      await pageA.screenshot({
        path: testInfo.outputPath('02-account-a-invited-account-b.png'),
        fullPage: true,
        animations: 'disabled',
      });

      await pageB.goto('/invitations');
      await expect(pageB.getByText(`${accountA.namespace}/${repositoryName}`)).toBeVisible();
      await pageB.getByRole('button', { name: 'Accept invitation' }).click();
      await expect(
        pageB.getByRole('main').getByText('Invitation accepted', { exact: true })
      ).toBeVisible();
      await pageB.getByRole('link', { name: 'Open project', exact: true }).click();
      await expect(pageB.getByRole('link', { name: 'State', exact: true })).toHaveAttribute(
        'aria-current',
        'page'
      );

      const branchSwitcher = pageB.getByRole('button', {
        name: 'Switch branches/tags, current branch main',
      });
      const branchSearch = pageB.getByLabel('Find or create branch');
      await branchSwitcher.click();
      await expect(branchSearch)
        .toBeVisible({ timeout: 1_000 })
        .catch(async () => branchSwitcher.click());
      await branchSearch.fill(branchName);
      const createBranch = pageB.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith('/api/v1/branches') &&
          response.request().method() === 'POST'
      );
      await pageB
        .getByRole('menuitem', { name: `Create branch ${branchName} from main`, exact: true })
        .click();
      expect((await createBranch).status()).toBe(201);
      await expect(pageB).toHaveURL((url) =>
        url.pathname.endsWith(`/branches/${encodeURIComponent(branchName)}/workspace-shell`)
      );
      await openClassicWorkspace(pageB, branchName);

      const evidenceFileName = `browser-collaboration-${runId}.txt`;
      const sourcesButton = pageB.getByRole('button', { name: /Workspace sources/ });
      await expect(sourcesButton).toBeEnabled();
      await sourcesButton.press('Enter');
      const fileChooser = pageB.waitForEvent('filechooser');
      await pageB.getByRole('menuitem', { name: 'Add source', exact: true }).click();
      await (await fileChooser).setFiles({
        name: evidenceFileName,
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Product collaborators need account B to author a reviewed change and account A to merge its pull request.'
        ),
      });
      await expect(pageB.getByText(`${evidenceFileName} added as source evidence.`)).toBeVisible();

      await openWorkspaceTool(pageB, 'Edit Draft');
      const draftDialog = pageB.getByRole('dialog', { name: 'Edit Workspace Draft' });
      await expect(draftDialog).toBeVisible();
      await draftDialog.getByRole('button', { name: 'Edit outcome', exact: true }).click();
      await draftDialog
        .getByRole('region', { name: 'Edit current Draft value' })
        .getByLabel('New value')
        .fill(changeText);
      await draftDialog.getByLabel('Comment (optional)').fill('Verify two-account browser collaboration');
      const saveDraft = pageB.waitForResponse(
        (response) =>
          /\/workspaces\/[^/]+\/authoring\/actions$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await draftDialog.getByRole('button', { name: 'Save change', exact: true }).click();
      await expect(draftDialog.getByRole('button', { name: 'Edit outcome' })).toBeVisible();
      await draftDialog.getByRole('button', { name: 'Close', exact: true }).click();

      const loadLatest = pageB.getByRole('button', { name: 'Load latest', exact: true });
      await loadLatest.click();
      await expect(loadLatest).toBeHidden();
      const savedDraft = await saveDraft;
      expect(savedDraft.ok(), await savedDraft.text()).toBe(true);

      const prepareReview = pageB.waitForResponse(
        (response) =>
          /\/workspaces\/[^/]+\/authoring\/reviews$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await expect(pageB.getByText(/\d+ unsaved/, { exact: false })).toHaveCount(0);
      await openWorkspaceTool(pageB, 'Draft preview');
      const prepareButton = pageB.getByRole('button', { name: 'Review changes', exact: true });
      await expect(prepareButton).toBeVisible();
      await prepareButton.click();
      expect((await prepareReview).ok()).toBe(true);
      const approveAndCommit = pageB.getByRole('button', {
        name: 'Approve and commit',
        exact: true,
      });
      await expect(approveAndCommit).toBeEnabled();
      const commitBranch = pageB.waitForResponse(
        (response) =>
          /\/workspaces\/[^/]+\/transition\/decide$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await approveAndCommit.click();
      expect((await commitBranch).ok()).toBe(true);
      await expect(pageB.getByRole('link', { name: 'View in History' })).toBeVisible();
      await pageB.screenshot({
        path: testInfo.outputPath('03-account-b-committed-feature-branch.png'),
        fullPage: true,
        animations: 'disabled',
      });

      await pageB.getByRole('link', { name: 'Reviews', exact: true }).click();
      const pullRequestsB = pageB.getByRole('link', { name: 'Pull requests', exact: true });
      await pullRequestsB.click();
      await expect(pullRequestsB)
        .toHaveAttribute('aria-current', 'page', { timeout: 2_000 })
        .catch(async () => pullRequestsB.click());
      await expect(pullRequestsB).toHaveAttribute('aria-current', 'page');
      await pageB
        .getByRole('button', { name: /New pull request|Create PR/ })
        .first()
        .click();
      await expect(pageB.getByLabel('Base branch')).toContainText('main');
      await pageB.getByLabel('Source branch').click();
      await pageB.getByRole('option', { name: new RegExp(`^${escapeRegExp(branchName)}`) }).click();
      await pageB.getByLabel('Title', { exact: true }).fill(pullRequestTitle);
      await expect(pageB.getByRole('button', { name: 'Create pull request' })).toBeEnabled();
      const createPullRequest = pageB.waitForResponse(
        (response) =>
          /\/api\/v1\/projects\/[^/]+\/pull-requests$/.test(new URL(response.url()).pathname) &&
          response.request().method() === 'POST'
      );
      await pageB.getByRole('button', { name: 'Create pull request' }).click();
      expect((await createPullRequest).status()).toBe(201);
      const pullRequestHeading = pageB.getByRole('heading', { name: pullRequestTitle });
      await expect(pullRequestHeading)
        .toBeVisible({ timeout: 1_500 })
        .catch(async () => {
          await pageB
            .getByRole('list', { name: 'Pull requests' })
            .getByRole('button', { name: new RegExp(`^${escapeRegExp(pullRequestTitle)}`) })
            .click();
          await pageB
            .getByRole('button', {
              name: new RegExp(`View PR #\\d+: ${escapeRegExp(pullRequestTitle)}`),
            })
            .click();
          await expect(pullRequestHeading).toBeVisible();
        });
      await pageB.screenshot({
        path: testInfo.outputPath('04-account-b-opened-pull-request.png'),
        fullPage: true,
        animations: 'disabled',
      });

      await pageA.getByRole('link', { name: 'Reviews', exact: true }).click();
      const pullRequestsA = pageA.getByRole('link', { name: 'Pull requests', exact: true });
      await pullRequestsA.click();
      await expect(pullRequestsA)
        .toHaveAttribute('aria-current', 'page', { timeout: 2_000 })
        .catch(async () => pullRequestsA.click());
      await expect(pullRequestsA).toHaveAttribute('aria-current', 'page');
      await pageA
        .getByRole('list', { name: 'Pull requests' })
        .getByRole('button', { name: new RegExp(`^${escapeRegExp(pullRequestTitle)}`) })
        .click();
      await pageA
        .getByRole('button', {
          name: new RegExp(`View PR #\\d+: ${escapeRegExp(pullRequestTitle)}`),
        })
        .click();
      const mergeButton = pageA.getByRole('button', { name: 'Merge PR' });
      if (!(await mergeButton.isEnabled())) {
        const saveAndRecheck = pageA.getByRole('button', {
          name: 'Save & recheck Schema and content',
          exact: true,
        });
        if (await saveAndRecheck.isVisible()) await saveAndRecheck.click();
        else await pageA.getByRole('button', { name: 'Rerun readiness' }).click();
      }
      await expect(mergeButton).toBeEnabled({ timeout: 30_000 });
      const mergePullRequest = pageA.waitForResponse(
        (response) =>
          /\/api\/v1\/projects\/[^/]+\/pull-requests\/[^/]+\/merge$/.test(
            new URL(response.url()).pathname
          ) && response.request().method() === 'POST'
      );
      await mergeButton.click();
      await pageA.getByRole('button', { name: 'Confirm merge' }).click();
      expect((await mergePullRequest).ok()).toBe(true);
      await expect(pageA.getByText('Merged', { exact: true }).first()).toBeVisible();
      await pageA.getByRole('link', { name: 'State', exact: true }).click();
      await pageA.getByRole('tab', { name: /Structure/ }).click();
      await pageA.getByRole('button', { name: 'Code', exact: true }).click();
      await expect(pageA.getByRole('region', { name: 'State structure' })).toContainText(changeText);
      await pageA.screenshot({
        path: testInfo.outputPath('05-account-a-verified-merged-state.png'),
        fullPage: true,
        animations: 'disabled',
      });

      const captureCommunity = async (name: string) =>
        pageA.screenshot({
          path: testInfo.outputPath('community-' + name + '.png'),
          animations: 'disabled',
        });
      const community = pageA.getByRole('link', { name: 'Community', exact: true });
      const projectGuests = pageA.waitForResponse((r) => r.url().endsWith('/guests') && r.ok());
      const summaryRead = pageA.waitForResponse(
        (r) =>
          new URL(r.url()).pathname.endsWith('/commits') &&
          new URL(r.url()).searchParams.get('projection') === 'summary' &&
          r.ok()
      );
      const prsRead = pageA.waitForResponse(
        (r) => new URL(r.url()).pathname.endsWith('/pull-requests') && r.ok()
      );
      await community.click();
      const table = pageA.getByRole('table', { name: 'Repository collaborators' });
      await expect(table).toBeVisible();
      const guest = (await (await projectGuests).json()).data.guests.find(
        (row: { principal: { display_name: string } }) =>
          row.principal.display_name === accountB.displayName
      );
      expect(guest?.role).toBe('editor');
      const actorId = 'user:' + guest.principal.principal_id;
      const results = (await (await summaryRead).json()).data.commits;
      for (const item of results) expect(item).not.toHaveProperty('content');
      const reviewed = (await (await prsRead).json()).data.pull_requests.find(
        (pr: { title: string }) => pr.title === pullRequestTitle
      );
      expect(reviewed).toMatchObject({ author_id: actorId, author_kind: 'human' });
      const fromB = table.getByRole('row').filter({ hasText: accountB.displayName });
      await expect(fromB).toHaveCount(1);
      const pr = fromB.getByRole('link', {
        name: 'PR #' + reviewed.number + ' ' + pullRequestTitle,
      });
      await expect(pr).toBeVisible();
      await captureCommunity('people');
      const commit = results.find(
        (row: { committed_by?: { id: string } }) => row.committed_by?.id === actorId
      );
      expect(commit?.id).toBe(reviewed.source_commit_id);
      const revision = fromB.getByRole('link', {
        name: new RegExp('^Commit #' + commit.address_number + ' '),
      });
      await expect(revision).toBeVisible();
      expect(
        new URL((await revision.getAttribute('href'))!, pageA.url()).searchParams.get('commit')
      ).toBe(commit.id);
      await expect(fromB.getByRole('link', { name: /^Commit/ })).toHaveCount(1);
      await expect(
        table
          .getByRole('row')
          .filter({ hasText: accountA.displayName })
          .getByRole('link', { name: /^PR #/ })
      ).toHaveCount(0);
      await pr.click();
      const back = pageA.getByRole('link', { name: 'Back to Community' });
      await expect(back).toBeVisible();
      await expect(pageA.getByRole('heading', { name: pullRequestTitle })).toBeVisible();
      await expect(
        pageA.getByText('Opened by ' + accountB.displayName + ' (@' + accountB.username + ')', {
          exact: true,
        })
      ).toBeVisible();
      await captureCommunity('pr');
      await back.click();
      await expect(pr).toBeFocused();
      await captureCommunity('pr-return');
      await revision.click();
      const historyBack = pageA.getByRole('button', { name: 'Back to Community' });
      await expect(historyBack).toBeVisible();
      await expect(
        pageA.getByRole('region', { name: 'Selected commit' }).getByRole('link', {
          name: 'View State at ' + commit.id.replace('sha256:', '').slice(0, 7),
        })
      ).toBeVisible();
      await expect(pageA.getByRole('region', { name: 'Selected commit' })).toContainText(
        'Committed by ' + accountB.displayName + ' (@' + accountB.username + ')'
      );
      await captureCommunity('history');
      await historyBack.click();
      await expect(revision).toBeFocused();
      await captureCommunity('history-return');
      await pageA.getByRole('link', { name: 'Manage project access' }).click();
      await expect(projectAccess).toBeFocused();
      await expect(projectAccess).toContainText(accountB.displayName);
      await expect(pageA.getByRole('link', { name: 'Access', exact: true })).toHaveAttribute(
        'aria-current',
        'true'
      );
      await expect(projectAccess).toBeInViewport();
      await captureCommunity('settings');
      const projectRole = projectAccess.getByRole('combobox', {
        name: 'Project guest role for ' + accountB.displayName,
      });
      await expect(projectRole).toHaveValue('editor');
      const namespaceMembers = projectAccess.getByRole('link', { name: 'Namespace members' });
      await expect(namespaceMembers).toBeVisible();
      await expect(
        projectAccess.getByRole('row').filter({ hasText: accountA.displayName })
      ).toContainText('owner');
      await expect(
        projectAccess
          .getByRole('row')
          .filter({ hasText: accountA.displayName })
          .getByRole('combobox')
      ).toHaveCount(0);
      // B has a project grant but no membership in A's namespace.
      await projectRole.selectOption('admin');
      await expect(
        projectAccess.getByText(
          'Project guest role for ' + accountB.displayName + ' updated to admin.'
        )
      ).toBeVisible();
      let directoryReads = 0;
      pageB.on('request', (request) => {
        if (/\/namespaces\/[^/]+\/members$/.test(new URL(request.url()).pathname))
          directoryReads++;
      });
      await pageB.getByRole('link', { name: 'Community', exact: true }).click();
      await expect(pageB.getByText(/Namespace members unavailable/)).toBeVisible();
      await pageB.getByRole('link', { name: 'Manage project access' }).click();
      const guestAccess = pageB.getByRole('region', { name: 'Project access' });
      await expect(guestAccess).toBeFocused();
      await expect(guestAccess.getByText(/Namespace roles unavailable/)).toBeVisible();
      await expect(
        guestAccess.getByRole('combobox', {
          name: 'Project guest role for ' + accountB.displayName,
        })
      ).toHaveValue('admin');
      await expect(guestAccess.getByRole('link', { name: 'Namespace members' })).toHaveCount(0);
      await expect(guestAccess.getByRole('button', { name: 'Add people' })).toBeEnabled();
      await pageB.screenshot({
        path: testInfo.outputPath('community-project-only.png'),
        animations: 'disabled',
      });
      expect(directoryReads).toBe(0);
      await projectRole.selectOption('viewer');
      await expect(
        projectAccess.getByText(
          'Project guest role for ' + accountB.displayName + ' updated to viewer.'
        )
      ).toBeVisible();
      await expect(projectRole).toHaveValue('viewer');
      await captureCommunity('guest-role');
      // Reloading Settings, visiting Members and returning to the contributor
      // fetches the directory and commit list in the owner's request window.
      await waitForRequestBudget(contextA.request, 65);
      await pageA.reload();
      await expect(projectAccess).toBeFocused();
      await expect(projectRole).toHaveValue('viewer');
      const backToPeople = pageA.getByRole('link', { name: 'Back to Community' });
      await expect(backToPeople).toBeVisible();
      await backToPeople.click();
      await expect(fromB).toContainText('viewer');
      await pageA.getByRole('link', { name: 'Manage project access' }).click();
      await expect(projectAccess).toBeFocused();
      await expect(pageA).toHaveURL((url) => url.hash === '#access');
      await namespaceMembers.click();
      await expect(pageA).toHaveURL(
        (url) =>
          url.pathname === '/settings/members' &&
          url.searchParams.get('namespace') === accountA.namespace &&
          !!url.searchParams.get('returnTo')?.endsWith('/settings#access')
      );
      await expect(pageA.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
      await expect(pageA.getByRole('list', { name: 'Members', exact: true })).toBeVisible();
      await captureCommunity('namespace');
      await pageA.reload();
      await pageA.getByRole('link', { name: 'Back to project access' }).click();
      await expect(projectAccess).toBeFocused();
      await expect(projectRole).toHaveValue('viewer');
      await expect(backToPeople).toBeVisible();
      await captureCommunity('namespace-return');
      await backToPeople.click();
      await expect(revision).toBeFocused();
      await expect(fromB).toContainText('viewer');
      await captureCommunity('contribution-return');
      // The merge title contains a PR number. The decision itself points to a
      // different object, the resulting commit, and is not an authorship claim.
      const merged = results.find((row: { id: string }) => row.id === reviewed.merge_commit_id);
      expect(merged?.address_number).toBeTruthy();
      const decision = table
        .getByRole('row')
        .filter({ hasText: accountA.displayName })
        .getByRole('link', {
          name: new RegExp('^Decision on commit #' + merged.address_number + ' '),
        });
      // The browser and the default server-side probe have separate request windows.
      await waitForRequestBudget(contextA.request, 25);
      // Fail exactly one parent read, then let the retry use the real first parent.
      await pageA.route(
        (url) => decodeURIComponent(url.pathname) === '/api/v1/commits/' + merged.parents[0],
        (route) =>
          route.fulfill({
            status: 429,
            json: {
              error: {
                code: 'RATE_LIMITED',
                message: 'Too many requests. Please try again later.',
              },
            },
          }),
        { times: 1 }
      );
      await decision.click();
      const selected = pageA.getByRole('region', { name: 'Selected commit' });
      await expect(
        selected.getByRole('link', {
          name: 'View State at ' + merged.id.replace('sha256:', '').slice(0, 7),
        })
      ).toBeVisible();
      await expect(selected).toContainText('Decided by ' + accountA.displayName);
      const retry = selected.getByRole('button', { name: 'Retry comparison' });
      await expect(retry).toBeVisible();
      await expect(selected.getByRole('button', { name: 'Structure diff' })).toHaveCount(0);
      await captureCommunity('decision-retry');
      await retry.click();
      await expect(selected.getByText(changeText, { exact: true })).toBeVisible();
      await expect(selected.getByRole('alert')).toHaveCount(0);
      await captureCommunity('decision');
      await historyBack.click();
      await expect(decision).toBeFocused();
      await captureCommunity('decision-return');
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});

async function registerAndOnboard(
  page: Page,
  account: {
    username: string;
    password: string;
    displayName: string;
    namespace: string;
  }
): Promise<void> {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Create account', exact: true }).click();
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByLabel(/Display name/).fill(account.displayName);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL('/onboarding/namespace');
  await page.getByLabel('Personal namespace').fill(account.namespace);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(`/${account.namespace}`);
  await expect(page.getByRole('heading', { name: /^Repositories/ })).toBeVisible();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
