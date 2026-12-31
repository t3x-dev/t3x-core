import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { ChatTasks, fixtureChat } from '../fixtures/mcp-oauth-chat';
import { API_BASE, waitForRequestBudget } from '../fixtures/api-helpers';
import {
  account,
  type DraftVersion,
  initializeQualificationSchema,
  invoke,
  type Mcp,
  mintDirect,
  type PreparedReview,
  registerBrowser,
} from '../fixtures/mcp-qualification';
import { openDraft } from '../fixtures/workspace-tools';

const requireMcp = createRequire(resolve(process.cwd(), '../../apps/mcp/package.json'));
const { Client } = requireMcp('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = requireMcp(
  '@modelcontextprotocol/sdk/client/streamableHttp.js'
);
const clientId = 't3x-qualification-chat';
const clientInfo = { name: 'Qualification Chat', version: '1.0' };
const callback = new URL(
  process.env.T3X_E2E_MCP_CALLBACK_URL || 'http://127.0.0.1:38497/oauth/callback'
);
const resource = new URL(process.env.T3X_MCP_RESOURCE_URL || 'http://127.0.0.1:3001/mcp');
const issuer = new URL(process.env.WEBUI_URL || 'http://localhost:3000').origin;

test.use({
  trace: 'off',
  screenshot: 'off',
  video: 'off',
  ...(process.env.T3X_E2E_CHROME_CHANNEL === 'chrome' && { channel: 'chrome' }),
});
test.skip(
  process.env.T3X_E2E_MCP_ISOLATED !== '1' ||
    process.env.T3X_E2E_AUTH_ENABLED !== '1' ||
    (process.env.T3X_E2E_MCP_PHASE !== undefined &&
      process.env.T3X_E2E_MCP_PHASE !== 'oauth-delegation') ||
    !process.env.T3X_MCP_RESOURCE_URL,
  'Requires an isolated, authenticated OAuth deployment with a registered callback.'
);

interface PullRequest {
  number: number;
  status: string;
  page: string;
  version?: string;
  commit?: string;
  next_step: string;
  open_comments: { id: string; words: string }[];
}
type ToolClient = Pick<Mcp, 'call'>;
type ToolResult = Awaited<ReturnType<ToolClient['call']>>;
async function connectBearer(token: string) {
  const client = new Client(clientInfo);
  await client.connect(
    new StreamableHTTPClientTransport(resource, {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    })
  );
  return {
    call: (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args }) as Promise<ToolResult>,
    listTools: async () =>
      (await client.listTools()).tools as {
        name: string;
        inputSchema: { properties?: Record<string, { enum?: string[] }> };
      }[],
    close: () => client.close(),
  };
}

async function prepare(client: ToolClient, project_id: string, workspace_id: string) {
  return invoke<PreparedReview>(client, 't3x_draft_review', {
    action: 'prepare',
    project_id,
    workspace_id,
    request_id: randomUUID(),
    ...(await revisions(client, project_id, workspace_id)),
  });
}

async function revisions(client: ToolClient, project_id: string, id: string) {
  const draft = await invoke<DraftVersion>(client, 't3x_query', {
    target: 'workspace_activity',
    project_id,
    id,
  });
  return {
    expected_workspace_revision: draft.workspaceRevision,
    expected_revision: draft.compositionRevision,
    expected_ref_head: draft.basis.refHead,
  };
}

async function acceptAndCommit(
  client: ToolClient,
  project_id: string,
  prepared: PreparedReview,
  expected_head: string | null,
  /** Who approves. The client itself, unless a person does it. */
  approver = client
) {
  const transition_id = prepared.view.transition_id;
  const { decision_digest } = await invoke<{ decision_digest: string }>(
    approver,
    'decide_transition',
    {
      project_id,
      transition_id,
      request_id: randomUUID(),
      outcome: 'accepted',
      precondition: prepared.view.precondition,
    }
  );
  const { commit_digest } = await invoke<{ commit_digest: string }>(client, 'commit_transition', {
    project_id,
    transition_id,
    request_id: randomUUID(),
    decision_digest,
    expected_head,
  });
  return commit_digest;
}

async function authorize(
  page: Page,
  host: ReturnType<typeof fixtureChat>,
  task: string,
  options: {
    repository?: string;
    chooseId?: string;
    /** Leave the choice of projects open and make it on the page. */
    projects?: 'all' | string[];
    branch?: string;
    expectedDetail?: RegExp;
    signIn?: { username: string; password: string };
    run?: (token: string) => Promise<string>;
  }
) {
  const job = host.tasks.start(task);
  const chatUrl = host.chatUrl(job.chat);
  let authUrl: URL | undefined;
  let verifier = '';
  const provider = {
    redirectUrl: callback.href,
    clientMetadata: {
      client_name: clientInfo.name,
      redirect_uris: [callback.href],
      token_endpoint_auth_method: 'none',
    },
    clientInformation: () => ({ client_id: clientId, issuer, token_endpoint_auth_method: 'none' }),
    state: () => job.state,
    tokens: () => {
      const token = host.tasks.find(job.state)?.token;
      return token ? { access_token: token } : undefined;
    },
    saveTokens: (value: { access_token: string }) => {
      if (!host.tasks.storeToken(job.state, value.access_token))
        throw new Error('This task no longer accepts the credential.');
    },
    saveCodeVerifier: (value: string) => {
      verifier = value;
    },
    codeVerifier: () => verifier,
    redirectToAuthorization: (url: URL) => {
      expect(url.origin).toBe(issuer);
      expect(url.searchParams.get('resource')).toBe(resource.href);
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('scope')).toBe('repository:commit');
      if (options.repository) url.searchParams.set('repository', options.repository);
      if (!options.projects) url.searchParams.set('branch', options.branch || 'main');
      expect(url.searchParams.has('task')).toBe(false);
      authUrl = url;
    },
  };
  const transport = new StreamableHTTPClientTransport(resource, { authProvider: provider });
  host.connections.set(job.state, {
    url: () => authUrl,
    exchange: (code) => transport.finishAuth(code),
    run:
      options.run ??
      (async (token) => {
        const verified = await connectBearer(token);
        try {
          const context = await invoke<{ project_id: string }>(verified, 't3x_context', {});
          if (options.chooseId && context.project_id !== options.chooseId)
            throw new Error('This connection belongs to another repository.');
          return 'Connected to ' + context.project_id;
        } finally {
          await verified.close();
        }
      }),
  });
  const client = new Client(clientInfo);
  try {
    // The real HTTP 401 challenge drives SDK discovery and PKCE generation.
    await expect(client.connect(transport)).rejects.toThrow();
    expect(authUrl, 'the SDK opened an authorization request').toBeDefined();
    if (options.signIn) await page.context().clearCookies();
    await page.goto(chatUrl);
    await page.getByRole('link', { name: 'Authorize in T3X' }).click();
    if (options.signIn) {
      await expect(page).toHaveURL((url) => {
        const returnTo = url.searchParams.get('callbackUrl');
        return (
          url.origin === issuer &&
          url.pathname === '/login' &&
          returnTo !== null &&
          new URL(returnTo, issuer).href === authUrl?.href
        );
      });
      await page.getByLabel('Username').fill(options.signIn.username);
      await page.getByLabel('Password').fill(options.signIn.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    }
    if (options.projects) {
      const name = options.projects === 'all' ? /^All my projects/ : /^Selected projects/;
      await page.getByRole('radio', { name }).check();
      if (options.projects !== 'all')
        for (const project of options.projects)
          await page.getByRole('checkbox', { name: project, exact: true }).check();
      await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
      await page.locator('article').screenshot({
        path: test.info().outputPath(
          options.projects === 'all' ? 'consent-all-projects.png' : 'consent-selected-projects.png'
        ),
      });
    } else if (options.chooseId) {
      const picker = page.getByRole('combobox', { name: 'Which project?' });
      await expect(picker).toBeVisible();
      await page
        .locator('article')
        .screenshot({ path: test.info().outputPath('choose-repository.png') });
      await picker.selectOption(options.chooseId);
    } else {
      await expect(
        page.getByText(options.repository!.split('/').at(-1)!, { exact: true })
      ).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Which project?' })).toHaveCount(0);
      if (host.count() === 1)
        await page.locator('article').screenshot({ path: test.info().outputPath('consent.png') });
    }
    // An app can write to every module by default. The person can lower each one.
    for (const name of ['State', 'Schema', 'Pull requests'])
      await expect(page.getByRole('combobox', { name, exact: true })).toHaveValue('write');
    if (options.expectedDetail) await expect(page.getByText(options.expectedDetail)).toBeVisible();
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect(page).toHaveURL(chatUrl, { timeout: 40_000 });
    await expect(page.getByText(task, { exact: true })).toBeVisible();
    const finished = host.tasks.find(job.state);
    if (!finished?.token || finished.stage !== 'done')
      throw new Error('The original chat did not complete its authenticated continuation.');
    return { job: finished, token: finished.token };
  } finally {
    await client.close();
  }
}

async function previewSchemaReadiness(
  page: Page,
  repository: string,
  expected: string,
  screenshotName: string
) {
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback.href,
    response_type: 'code',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    resource: resource.href,
    scope: 'repository:commit',
    state: randomUUID(),
    repository,
    branch: 'main',
  });
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/mcp-delegations/consent'),
    page.goto(issuer + '/settings/agent-access/authorize?' + query),
  ]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    repositoryLocked: true,
    selected: { name: repository, branch: 'main', outcome: 'eligible', readinessDetail: expected },
  });
  const card = page.locator('article');
  await expect(card.getByText(expected, { exact: false })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
  await card.screenshot({ path: test.info().outputPath(screenshotName) });
}

test('resume an OAuth task in its originating chat and verify the exact agent commit', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const identity = account('oauth');
  const owner = await registerBrowser(page, identity);
  const { project_id } = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'editorial',
    namespace: identity.namespace,
  });
  const other = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'reviewed',
    namespace: identity.namespace,
  });
  const repository = identity.namespace + '/editorial';
  const absent = await page.request.get(
    issuer + '/api/v1/projects/' + project_id + '/transition-policy-binding?ref_name=main'
  );
  expect(absent.status()).toBe(404);
  await test.step('preview a new repository without a Schema', async () => {
    await previewSchemaReadiness(
      page,
      repository,
      'The Agent can collect sources now. Choose a Schema before its first content commit.',
      'empty-repository-consent.png'
    );
  });
  const schemaWorkspace = 'first-personal-schema';
  await initializeQualificationSchema(
    owner.actor,
    project_id,
    schemaWorkspace,
    await owner.evidence(project_id)
  );
  await test.step('preview the selected first Schema before human approval', async () => {
    await previewSchemaReadiness(
      page,
      repository,
      'This Workspace has a selected Schema. You commit the first Schema.',
      'first-schema-consent.png'
    );
  });
  const human = await connectBearer(owner.session);
  const host = fixtureChat(callback, issuer);
  if (callback.hostname !== '127.0.0.1' || callback.protocol !== 'http:')
    throw new Error('The test callback must be local loopback.');
  host.server.listen(Number(callback.port), '127.0.0.1');
  await once(host.server, 'listening');
  const clients = [human];
  try {
    const base = await acceptAndCommit(
      human,
      project_id,
      await prepare(human, project_id, schemaWorkspace),
      null
    );
    await initializeQualificationSchema(
      owner.actor,
      other.project_id,
      schemaWorkspace,
      await owner.evidence(other.project_id)
    );
    const protectedBase = await acceptAndCommit(
      human,
      other.project_id,
      await prepare(human, other.project_id, schemaWorkspace),
      null
    );
    await owner.actor('PUT', '/branches/rules', {
      project_id: other.project_id,
      branch_name: 'main',
      rules: { commit: { require_independent_review: true } },
    });
    const prd = {
      title: 'December editorial plan',
      summary: { problem: 'Organize topics', audience: 'Editors', outcome: 'Approved plan' },
      requirements: {
        core: {
          title: 'Update editorial plan',
          priority: 'must',
          acceptance: ['Read back the exact plan'],
        },
      },
    };
    const message = 'Update the editorial plan and commit it.';
    let agentCommit = '';
    let agentReviewNumber = '';
    const { job, token } = await authorize(page, host, message, {
      repository,
      signIn: identity,
      async run(token) {
        const agent = await connectBearer(token);
        try {
          const context = await invoke<{ transition_scopes: string[] }>(agent, 't3x_context', {});
          expect(context).toMatchObject({
            actor_kind: 'agent',
            credential_kind: 'mcp',
            project_id,
            transition_scopes: expect.arrayContaining([
              'transition:propose',
              'transition:verify',
              'transition:commit:create',
              'transition:ref:advance',
            ]),
          });
          expect(
            await invoke(agent, 't3x_resolve_repository', { repository, ref: 'main' })
          ).toMatchObject({ project_id, ref: 'main', head_commit_hash: base });
          const tools = await agent.listTools();
          const reviewActions = tools.find((tool) => tool.name === 't3x_draft_review');
          const decisions = tools.find((tool) => tool.name === 'decide_transition');
          expect(reviewActions?.inputSchema.properties?.action?.enum).toContain('prepare');
          expect(decisions?.inputSchema.properties?.outcome?.enum).toContain('accepted');
          expect(tools.some((tool) => tool.name === 'commit_transition')).toBe(true);
          const change = (extra: object, value = prd, quote = message) => ({
            repository,
            request_id: randomUUID(),
            operations: [{ set: { path: 'prd', value } }],
            quote,
            ...extra,
          });
          // Main takes no commit from the app. Its work goes on a branch of its own.
          const straight = await agent.call('t3x_propose_change', change({}));
          expect(straight.content[0]?.text).toContain('NEW_BRANCH_REQUIRED');
          type Change = {
            status: string;
            commit: string;
            transition_id: string;
            review_page: string;
            pull_request?: PullRequest;
          };
          const new_branch = 'december-plan';
          // A value outside the Schema is the app's own mistake, so the app corrects it.
          const wrong = structuredClone(prd);
          wrong.requirements.core.priority = 'maybe';
          const mistake = await invoke<Change & { failed_checks: { path: string }[] }>(
            agent,
            't3x_propose_change',
            change({ new_branch }, wrong)
          );
          expect(mistake.status).toBe('check_failed');
          expect(JSON.stringify(mistake.failed_checks)).toContain('priority');
          const first = await invoke<Change>(
            agent,
            't3x_propose_change',
            change({ ref: new_branch })
          );
          expect(first.status).toBe('committed');
          expect(first.review_page).toContain(`${issuer}/${repository}/reviews/`);
          expect(
            await invoke(agent, 't3x_commit_result', {
              project_id,
              transition_id: first.transition_id,
              commit_digest: first.commit,
            })
          ).toMatchObject({
            commit: { digest: first.commit },
            branch: { head_commit_hash: first.commit },
          });
          expect(
            await invoke(agent, 't3x_resolve_repository', { repository, ref: 'main' })
          ).toMatchObject({ head_commit_hash: base });

          // "Can I open a pull request?"
          const opened = await invoke<PullRequest>(agent, 't3x_create_pull_request', {
            repository,
            branch: new_branch,
            title: 'December plan',
          });
          expect(opened).toMatchObject({ status: 'ready', into: 'main', branch: new_branch });
          expect(opened.page).toBe(
            `${issuer}/${repository}/pull-requests?pr=${opened.number}`
          );
          expect(opened.next_step).toContain('Can I merge?');
          // A new chat finds the open work.
          expect(await invoke(agent, 't3x_context', { repository })).toMatchObject({
            open_pull_requests: [
              { number: opened.number, title: 'December plan', branch: new_branch },
            ],
          });

          await waitForRequestBudget(request, 'fresh', owner.session);

          // A reader writes a comment. The app answers it with a commit on the same branch.
          const words = 'Please name the editors in the audience.';
          // The page of the person is on its way back to the chat, so this uses the request itself.
          const comment = await request.post(
            `${API_BASE}/projects/${project_id}/pull-requests/${opened.number}/comments`,
            { data: { body: words }, headers: { Authorization: 'Bearer ' + owner.session } }
          );
          expect(comment.ok()).toBe(true);
          const read = await invoke<PullRequest>(agent, 't3x_read_pull_request', {
            repository,
            number: opened.number,
          });
          expect(read.open_comments).toMatchObject([{ words }]);
          prd.summary.audience = 'Editors of the news desk';
          const fixed = await invoke<Change>(
            agent,
            't3x_propose_change',
            change(
              {
                ref: new_branch,
                comment: { id: read.open_comments[0]!.id, pull_request_number: opened.number },
              },
              prd,
              words
            )
          );
          expect(fixed.pull_request).toMatchObject({ number: opened.number, open_comments: [] });

          // The yes was for the version before that commit.
          const merge = (version?: string) =>
            agent.call('t3x_merge_pull_request', { repository, number: opened.number, version });
          const refused = await merge(read.version);
          expect(refused.content[0]?.text).toContain('PULL_REQUEST_CHANGED');
          const pullPage = await page.context().newPage();
          // A person's browser has its own address, and so its own request limit.
          await pullPage.setExtraHTTPHeaders({ 'x-forwarded-for': '198.51.100.20' });
          await pullPage.goto(opened.page);
          await expect(pullPage.getByRole('heading', { name: /December plan/ })).toBeVisible();
          await expect(pullPage.getByText(clientInfo.name + ' for @').first()).toBeVisible();
          await pullPage.screenshot({ path: test.info().outputPath('app-pull-request.png') });
          // Ticking Reviewed and running the same checks again keep the yes.
          const pull = `${API_BASE}/projects/${project_id}/pull-requests/${opened.number}`;
          const headers = { Authorization: 'Bearer ' + owner.session };
          const reviewed = (await (await request.get(`${pull}/merge-review`, { headers })).json())
            .data;
          const tick = await request.patch(`${pull}/merge-review`, {
            headers,
            data: {
              draft_id: reviewed.draft_id,
              expected_decision_revision: reviewed.decision_revision,
              decisions: {
                choices: { [reviewed.changes[0]!.id]: 'source' },
                keepRelationsFromSource: true,
                keepRelationsFromTarget: true,
              },
            },
          });
          expect(tick.ok()).toBe(true);
          expect((await request.post(`${pull}/checks/rerun`, { headers })).ok()).toBe(true);
          const merged = JSON.parse(
            (await merge(fixed.pull_request!.version)).content[0]?.text ?? ''
          ) as PullRequest;
          expect(merged.status).toBe('merged');
          await pullPage.reload();
          await expect(pullPage.getByText('merged', { exact: false }).first()).toBeVisible();
          await pullPage.screenshot({ path: test.info().outputPath('app-merged.png') });
          await pullPage.close();

          const commit = merged.commit!;
          expect(await invoke(agent, 't3x_diff', { project_id, base, target: commit })).toMatchObject({
            base: { digest: base },
            target: { digest: commit },
          });
          const result = await invoke<{ value: { prd: { title: string } } }>(
            agent,
            't3x_committed_state',
            { action: 'read', project_id, commit_digest: commit }
          );
          expect(result.value.prd).toMatchObject(prd);
          agentCommit = first.commit;
          agentReviewNumber = first.review_page.match(/reviews\/(\d+)/)![1]!;
          return 'Committed ' + result.value.prd.title + ' at ' + commit;
        } finally {
          await agent.close();
        }
      },
    });
    await expect(page.getByText(job.result!, { exact: true })).toBeVisible();
    await waitForRequestBudget(request, 90, owner.session);
    await test.step('reopen the fixed Review after the Agent commit', async () => {
      const reviewPage = await page.context().newPage();
      try {
        await reviewPage.goto(`${issuer}/${repository}/reviews/${agentReviewNumber}`);
        await reviewPage.getByRole('button', { name: 'Refresh', exact: true }).click();
        await expect(reviewPage.getByText('Done', { exact: true })).toBeVisible();
        await expect(reviewPage.getByRole('button', { name: 'Commit', exact: true })).toHaveCount(0);
        await expect(reviewPage.getByRole('button', { name: 'Request changes' })).toHaveCount(0);
        await expect(
          reviewPage.getByRole('link', { name: 'View in History' })
        ).toHaveAttribute('href', new RegExp(encodeURIComponent(agentCommit)));
        await expect(reviewPage.getByText(/^Committed · /)).toBeVisible();
        await reviewPage.screenshot({
          path: test.info().outputPath('fixed-review-after-mcp-commit.png'),
        });
      } finally {
        await reviewPage.close();
      }
    });
    await test.step('identify the Agent commit in State and History', async () => {
      const pinned = await page.request.get(
        `${issuer}/api/v1/commits/${encodeURIComponent(agentCommit)}?project_id=${project_id}`
      );
      expect(pinned.ok()).toBe(true);
      const { commit } = (await pinned.json()).data;
      expect(commit.committed_by.kind).toBe('agent');
      expect(commit.committed_by.id).toMatch(/^agent:/);
      expect(commit.operation_count).toBeGreaterThan(0);
      const agentName = clientInfo.name + ' for @';
      const byline = 'Committed by ' + agentName;
      const versionPage = await page.context().newPage();
      try {
        await versionPage.goto(
          `${issuer}/${repository}/commits/${commit.address_number}?view=overview`
        );
        const version = versionPage.getByRole('region', { name: 'Viewed version' });
        await expect(version).toContainText(agentName);
        // Without a message, State names the commit by what it changed. History says the same.
        const named = version.locator('p').getByRole('link');
        await expect(named).not.toHaveText(/^No (commit )?message/);
        const title = commit.message?.trim() || (await named.innerText());
        await expect(named).toHaveText(title);
        await versionPage.screenshot({ path: test.info().outputPath('mcp03-state.png') });
        await versionPage.goto(
          `${issuer}/${repository}/history/${commit.address_number}?view=list`
        );
        const list = versionPage.getByRole('region', { name: 'Commit list' });
        await expect(list.locator(`[data-item-id="${agentCommit}"]`)).toBeVisible();
        await expect(versionPage.getByRole('region', { name: 'Selected commit' })).toContainText(
          byline
        );
        await expect(versionPage.getByRole('heading', { name: title, exact: true })).toBeVisible();
        await versionPage.screenshot({ path: test.info().outputPath('mcp03-history.png') });
      } finally {
        await versionPage.close();
      }
    });
    const agent = await connectBearer(token);
    clients.push(agent);
    expect(
      (
        await request.get(API_BASE + '/auth/me/credential', {
          headers: { Authorization: 'Bearer ' + token },
        })
      ).status()
    ).toBe(401);
    const reused = await connectBearer(token);
    clients.push(reused);
    const branches = await invoke<Array<{ name: string }>>(reused, 't3x_query', {
      target: 'branches',
      project_id,
    });
    expect(branches.some((branch) => branch.name === 'main')).toBe(true);
    const followup = 'List branches using the current connection.';
    host.tasks.record(job.chat, followup, branches.map((branch) => branch.name).join(', '));
    await page.reload();
    await expect(page.getByText(followup, { exact: true })).toBeVisible();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Authorize in T3X' })).toHaveCount(0);
    expect(host.count()).toBe(1);
    const denied = await agent.call('t3x_query', {
      target: 'branches',
      project_id: other.project_id,
    });
    expect(denied.isError).toBe(true);

    await waitForRequestBudget(request, 90, owner.session);
    const otherGrant = await authorize(page, host, 'List the repository branches.', {
      chooseId: other.project_id,
      expectedDetail: /A person merges them/,
    });
    const second = await connectBearer(otherGrant.token);
    clients.push(second);
    expect(await invoke(second, 't3x_context', {})).toMatchObject({ project_id: other.project_id });
    const protectedWorkspace = await invoke<{ workspace_id: string }>(
      second,
      't3x_open_workspace',
      {
        project_id: other.project_id,
        ref: 'main',
        expected_head: protectedBase,
        request_id: randomUUID(),
      }
    );
    const protectedScope = {
      project_id: other.project_id,
      workspace_id: protectedWorkspace.workspace_id,
    };
    await invoke(second, 't3x_edit', {
      ...protectedScope,
      mode: 'draft',
      source: { quote: 'Make this change' },
      request_id: randomUUID(),
      ...(await revisions(second, protectedScope.project_id, protectedScope.workspace_id)),
      operations: [{ set: { path: 'prd', value: prd } }],
    });
    const protectedReview = await prepare(
      second,
      protectedScope.project_id,
      protectedScope.workspace_id
    );
    await test.step('open the Agent-prepared fixed Review from its current Draft', async () => {
      const reviewPage = await page.context().newPage();
      try {
        const root = `${issuer}/${identity.namespace}/reviewed`;
        await reviewPage.goto(
          `${root}/workspace-shell?draft=${protectedWorkspace.workspace_id}`
        );
        const draft = await openDraft(reviewPage);
        const open = draft.getByRole('link', { name: 'Open in Reviews', exact: true });
        const path = '/reviews/' + protectedReview.review.address_number;
        await expect(open).toHaveAttribute('href', new RegExp(path + '(?:\\?|$)'));
        await reviewPage.screenshot({
          path: test.info().outputPath('current-draft-fixed-review.png'),
        });
        const mutations: string[] = [];
        reviewPage.on('request', (request) => {
          if (
            request.method() !== 'GET' &&
            request.url().includes('/api/') &&
            request.url().includes('/workspaces/')
          )
            mutations.push(request.url());
        });
        // The draft keeps its place: the fixed review opens in a tab of its own.
        await reviewPage.goto(new URL((await open.getAttribute('href'))!, reviewPage.url()).href);
        await expect(reviewPage).toHaveURL((url) => url.pathname === new URL(root + path).pathname);
        const name = 'Review · #' + protectedReview.review.address_number;
        const fixed = reviewPage.getByRole('region', { name, exact: true });
        await expect(fixed.getByRole('heading').first()).toBeVisible();
        expect(mutations).toEqual([]);
      } finally {
        await reviewPage.close();
      }
    });
    const selfApproval = await second.call('decide_transition', {
      project_id: other.project_id,
      transition_id: protectedReview.view.transition_id,
      request_id: randomUUID(),
      outcome: 'accepted',
      precondition: protectedReview.view.precondition,
    });
    expect(selfApproval.isError).toBe(true);
    expect(
      await invoke(second, 't3x_resolve_repository', {
        repository: identity.namespace + '/reviewed',
        ref: 'main',
      })
    ).toMatchObject({ head_commit_hash: protectedBase });
    await waitForRequestBudget(request, 90, owner.session);
    await page.goto(issuer + '/' + repository + '/settings?view=agent-access');
    const management = page.getByRole('region', { name: 'Agent access' });
    await expect(management.getByRole('button', { name: 'Revoke access' })).toBeVisible();
    await management.screenshot({ path: test.info().outputPath('repository-agent-access.png') });
    const allow = page.getByRole('checkbox', { name: /^AI apps may merge/ });
    const mayMerge = async () =>
      (
        await invoke<{ transition_scopes: string[] }>(agent, 't3x_context', {})
      ).transition_scopes.includes('transition:decide:accept');
    // On for a new project, until the owner says no.
    await expect(allow).toBeChecked();
    expect(await mayMerge()).toBe(true);
    await management.screenshot({ path: test.info().outputPath('ai-apps-may-merge.png') });
    await allow.click();
    await expect(allow).not.toBeChecked();
    expect(await mayMerge()).toBe(false);
    await page.getByRole('button', { name: 'Revoke access' }).click();
    await expect(page.getByText(/^Revoked ·/)).toBeVisible();
    await expect(agent.call('t3x_context', {})).rejects.toMatchObject({ code: 401 });
    expect(await invoke(second, 't3x_context', {})).toMatchObject({ project_id: other.project_id });
    await waitForRequestBudget(request, 90, owner.session);
    await authorize(page, host, 'Read the latest editorial plan.', { repository });
    expect(host.count()).toBe(3);
    await test.step('repair a pre-issued Agent token and resume its checked Draft', async () => {
      await waitForRequestBudget(request, 90, owner.session);
      await page.goto(issuer + '/' + identity.namespace);
      const { project_id: id } = await owner.actor<{ project_id: string }>('POST', '/projects', {
        name: 'uat-recovery',
        namespace: identity.namespace,
      });
      const ref = { project_id: id, ref: 'main' };
      const globalPolicy =
        issuer + '/api/v1/projects/' + id + '/transition-policy-binding?ref_name=main';
      expect((await page.request.get(globalPolicy)).status()).toBe(404);
      await initializeQualificationSchema(
        owner.actor,
        id,
        schemaWorkspace,
        await owner.evidence(id)
      );
      const head = await acceptAndCommit(
        human,
        id,
        await prepare(human, id, schemaWorkspace),
        null
      );
      const existing = await mintDirect(owner.actor, id);
      const legacy = await connectBearer(existing.key);
      clients.push(legacy);
      const { workspace_id } = await invoke<{ workspace_id: string }>(
        legacy,
        't3x_open_workspace',
        {
          ...ref,
          expected_head: head,
          request_id: randomUUID(),
        }
      );
      const scope = { project_id: id, workspace_id };
      const content = { ...prd, title: 'Recovered UAT draft' };
      await invoke(legacy, 't3x_edit', {
        ...scope,
        mode: 'draft',
        source: { quote: 'Make this change' },
        request_id: randomUUID(),
        ...(await revisions(legacy, id, workspace_id)),
        operations: [{ set: { path: 'prd', value: content } }],
      });
      const saved = await revisions(legacy, id, workspace_id);
      const prepareArgs = { ...scope, ...saved, action: 'prepare' };
      const failed = await legacy.call('t3x_draft_review', {
        ...prepareArgs,
        request_id: randomUUID(),
      });
      expect(failed.isError).toBe(true);
      expect(JSON.parse(failed.content[0]?.text ?? '{}')).toMatchObject({
        error: {
          code: 'REVIEW_SNAPSHOT_POLICY_REQUIRED',
          details: {
            checks: {
              replay: { outcomes: ['verified'] },
              validation: { outcomes: ['passed'] },
            },
          },
        },
      });
      await page.goto(
        issuer + '/' + identity.namespace + '/uat-recovery/settings?view=agent-access'
      );
      const row = page
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'V1 agent fixture' }) });
      await row.screenshot({ path: test.info().outputPath('repair-saved-draft.png') });
      const repaired = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          new URL(response.url()).pathname === '/api/v1/mcp-delegations'
      );
      await row.getByRole('button', { name: 'Complete authorization' }).click();
      const response = await repaired;
      expect(response.ok()).toBe(true);
      expect((await response.json()).grant.id).toBe(existing.id);
      // Retry with the identical token, workspace, composition and base; only the request ID changes.
      expect(await revisions(legacy, id, workspace_id)).toEqual(saved);
      const snapshot = await invoke<PreparedReview>(legacy, 't3x_draft_review', {
        ...prepareArgs,
        request_id: randomUUID(),
      });
      expect(
        await invoke(legacy, 't3x_draft_review', {
          ...scope,
          action: 'read',
          snapshot_id: snapshot.review.snapshot_id,
        })
      ).toMatchObject({ snapshot_digest: snapshot.review.snapshot_digest });
      const committed = await acceptAndCommit(legacy, id, snapshot, head);
      expect(
        await invoke(legacy, 't3x_committed_state', {
          action: 'read',
          project_id: id,
          commit_digest: committed,
        })
      ).toMatchObject({ value: { prd: content } });
      expect((await page.request.get(globalPolicy)).status()).toBe(404);
    });
  } finally {
    await Promise.allSettled(clients.map((client) => client.close()));
    host.server.closeAllConnections();
    await new Promise<void>((done) => host.server.close(() => done()));
    host.tasks.dispose();
  }
});

test('one app connection reaches the chosen projects until it is disconnected', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await waitForRequestBudget(request, 'fresh');
  const identity = account('several');
  const owner = await registerBrowser(page, identity);
  const create = async (name: string) =>
    (
      await owner.actor<{ project_id: string }>('POST', '/projects', {
        name,
        namespace: identity.namespace,
      })
    ).project_id;
  const [plans, notes, budget] = [await create('plans'), await create('notes'), await create('budget')];
  const host = fixtureChat(callback, issuer);
  host.server.listen(Number(callback.port), '127.0.0.1');
  await once(host.server, 'listening');
  const clients: Pick<Mcp, 'close'>[] = [];
  const run = async () => 'Connected';
  const reach = async (agent: ToolClient, project_id: string) =>
    !(await agent.call('t3x_query', { target: 'branches', project_id })).isError;
  const listed = async (agent: ToolClient) =>
    (await invoke<{ project_id: string }[]>(agent, 't3x_query', { target: 'projects' }))
      .map((item) => item.project_id)
      .sort();
  try {
    const some = await authorize(page, host, 'Compare my plans and notes.', {
      projects: ['plans', 'notes'],
      run,
    });
    const selected = await connectBearer(some.token);
    clients.push(selected);
    expect(await invoke(selected, 't3x_context', {})).toMatchObject({
      actor_kind: 'agent',
      project_id: null,
    });
    expect(await listed(selected)).toEqual([plans, notes].sort());
    expect([
      await reach(selected, plans),
      await reach(selected, notes),
      await reach(selected, budget),
    ]).toEqual([true, true, false]);

    const every = await authorize(page, host, 'Summarize all my projects.', {
      projects: 'all',
      run,
    });
    const all = await connectBearer(every.token);
    clients.push(all);
    // The new approval replaced the narrower one.
    await expect(selected.call('t3x_context', {})).rejects.toMatchObject({ code: 401 });
    // The page is back in the chat. Projects are created from the T3X site.
    await page.goto(issuer + '/settings/agent-access');
    const later = await create('later');
    expect(await listed(all)).toEqual([plans, notes, budget, later].sort());
    expect(await reach(all, later)).toBe(true);
    // Web can save the private Workspace before the owner opens Draft activity.
    const saved = 'web-first';
    await owner.actor('PATCH', `/projects/${plans}/workspaces/${saved}`, {
      workspace: { id: saved, title: 'Plan', targetBranch: 'main', status: 'draft' },
    });
    const resumed = await invoke<{ workspace_id: string; workspace_revision: number }>(
      all,
      't3x_open_workspace',
      { project_id: plans, ref: 'main', expected_head: null, request_id: randomUUID() }
    );
    expect(resumed).toMatchObject({ workspace_id: saved, created: false });
    expect(await revisions(all, plans, saved)).toEqual({
      expected_workspace_revision: resumed.workspace_revision,
      expected_revision: 0,
      expected_ref_head: null,
    });
    const opened = await invoke<{ workspace_id: string }>(all, 't3x_open_workspace', {
      project_id: later,
      ref: 'main',
      expected_head: null,
      request_id: randomUUID(),
    });
    expect(opened.workspace_id).toBeTruthy();

    await page.goto(issuer + '/settings/agent-access');
    const apps = page.getByRole('region', { name: 'Connected apps' });
    await expect(apps.getByText(/^All my projects · Write/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('connected-apps.png'), fullPage: true });
    await apps.getByRole('button', { name: /^Disconnect/ }).click();
    await expect(apps).toHaveCount(0);
    await expect(all.call('t3x_context', {})).rejects.toMatchObject({ code: 401 });
  } finally {
    await Promise.allSettled(clients.map((client) => client.close()));
    host.server.closeAllConnections();
    await new Promise<void>((done) => host.server.close(() => done()));
    host.tasks.dispose();
  }
});

test('the host recovers the original task and suppresses stale continuations', async () => {
  const tasks = new ChatTasks();
  const first = tasks.start('First chat');
  const second = tasks.start('Second chat');
  let writes = 0;
  const run = async () => 'completed ' + ++writes;
  try {
    expect(tasks.beginExchange(first.state)).toBe(true);
    expect(tasks.storeToken(first.state, 'synthetic-only')).toBe(true);
    const restarted = new ChatTasks(tasks.directory);
    await Promise.all([restarted.recover(first.state, run), restarted.resume(first.state, run)]);
    expect(restarted.find(first.state)?.result).toBe('completed 1');
    expect(restarted.find(second.state)?.stage).toBe('waiting');
    expect(restarted.beginExchange(first.state)).toBe(false);

    const newState = restarted.retry(second.state, 'Revised second task');
    expect(restarted.find(newState)?.id).toBe(second.id);
    expect(restarted.beginExchange(second.state)).toBe(false);
    expect(restarted.beginExchange(newState)).toBe(true);
    expect(restarted.cancel(newState)).toBe(true);
    expect(restarted.storeToken(newState, 'synthetic-only')).toBe(false);
    await restarted.resume(newState, run);

    const third = restarted.start('Interrupted write');
    restarted.beginExchange(third.state);
    restarted.storeToken(third.state, 'synthetic-only');
    let finish!: () => void;
    const inFlight = restarted.resume(third.state, async () => {
      writes++;
      await new Promise<void>((done) => {
        finish = done;
      });
      return 'late result';
    });
    const recovery = new ChatTasks(tasks.directory);
    await recovery.recover(third.state, run);
    finish();
    await inFlight;
    expect(recovery.find(third.state)?.stage).toBe('uncertain');
    expect(writes).toBe(2);
  } finally {
    tasks.dispose();
  }
});

function oauthQuery(repository?: string) {
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callback.href,
    response_type: 'code',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    resource: resource.href,
    scope: 'repository:commit',
    state: randomUUID(),
    ...(repository ? { repository } : {}),
  });
  return { verifier, query };
}

test('Web preselection and Chat consent share one guarded repository approval', async ({
  page,
  browser,
}) => {
  test.setTimeout(210_000);
  await waitForRequestBudget(page.request, 'fresh');
  const route = issuer + '/api/v1/mcp-delegations';
  const consent = (query: URLSearchParams) => route + '/consent?' + query;
  const screen = (query: URLSearchParams) => issuer + '/settings/agent-access/authorize?' + query;
  const origin = { Origin: issuer };
  const legacy = oauthQuery().query;
  legacy.set('task', 'fixture-private-instruction');
  await page.goto(screen(legacy));
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/login' &&
      !new URL(url.searchParams.get('callbackUrl')!, issuer).searchParams.has('task')
  );
  expect(decodeURIComponent(page.url()).includes('fixture-private-instruction')).toBe(false);

  const accountA = account('coordinate');
  const owner = await registerBrowser(page, accountA);
  const { project_id: projectId } = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'personal',
    namespace: accountA.namespace,
  });
  const repository = accountA.namespace + '/personal';
  const listGrants = async () =>
    (await (await page.request.get(route + '?projectId=' + projectId)).json()).grants;

  await page.goto(issuer + '/' + repository + '/settings?view=agent-access');
  await page.getByRole('link', { name: 'Connect an Agent' }).click();
  await expect(page.getByRole('combobox', { name: 'Repository' })).toHaveValue(projectId);
  await page.getByRole('combobox', { name: 'Agent', exact: true }).selectOption(clientId);
  await page
    .locator('article')
    .screenshot({ path: test.info().outputPath('web-direct-selection.png') });
  const saved = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname.endsWith('/preselections') && res.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Continue in client' }).click();
  const selection = (await (await saved).json()) as { id: string };
  await expect(page.getByText(/Selection saved for/)).toBeVisible();
  await expect(page.getByText(resource.href, { exact: true })).toBeVisible();
  await page.locator('article').screenshot({ path: test.info().outputPath('manual-oauth-connection.png') });
  expect(await listGrants()).toHaveLength(0);

  const { query } = oauthQuery();
  const consentPage = await page.context().newPage();
  await consentPage.goto(screen(query));
  const savedPicker = consentPage.getByRole('combobox', { name: 'Use this saved selection' });
  await expect(savedPicker).toHaveValue('');
  await savedPicker.selectOption(selection.id);
  const access = consentPage.getByRole('combobox', { name: 'State', exact: true });
  await expect(access).toHaveValue('write');
  await consentPage.getByText('Advanced settings', { exact: true }).click();
  await consentPage.getByRole('combobox', { name: 'Writable branches' }).selectOption('current');
  await expect(consentPage.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
  await access.selectOption('read');
  await expect(consentPage.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
  await consentPage.setViewportSize({ width: 390, height: 844 });
  await consentPage.locator('article').screenshot({ path: test.info().outputPath('narrow-consent.png') });
  expect(await consentPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );

  // Use the registered callback without retaining its code or full URL in diagnostics.
  await consentPage.route(callback.origin + '/**', (request) =>
    request.fulfill({ status: 200, body: 'Returned to client' })
  );
  await consentPage.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(consentPage.getByText('Returned to client')).toBeVisible();
  await consentPage.close();
  await page.bringToFront();
  await expect(page.getByText(/This selection was used to authorize/)).toBeVisible();
  await expect(page.getByText(/Selection expires/)).toHaveCount(0);
  await page.locator('article').screenshot({ path: test.info().outputPath('used-selection.png') });
  await page.getByRole('link', { name: 'View repository Agent access' }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('view') === 'agent-access');
  const active = (await listGrants()).filter((grant: { revoked: boolean }) => !grant.revoked);
  expect(active).toHaveLength(1);
  expect(active[0].mode).toBe('read');

  const explicit = oauthQuery().query;
  explicit.set('preselection', selection.id);
  expect((await page.request.get(consent(explicit))).ok()).toBe(false);

  const otherContext = await browser.newContext({ baseURL: issuer });
  try {
    const other = await registerBrowser(await otherContext.newPage(), account('colead'));
    const person = await other.actor<{ id: string }>('GET', '/auth/me');
    await owner.actor('PUT', '/projects/' + projectId + '/guests', {
      principal: { kind: 'human', principal_id: person.id },
      role: 'admin',
      expires_at: null,
    });
    const attempt = oauthQuery(repository).query;
    attempt.set('requestedMode', 'commit');
    const endpoint = consent(attempt);
    const preview = await (await page.request.get(endpoint)).json();
    const approve = {
      decision: 'approve',
      previewVersion: preview.previewVersion,
      projectId,
      branch: 'main',
      branchOnly: false,
      mode: 'commit',
      schemaWrite: true,
      days: 7,
    };
    const cancel = { decision: 'cancel', previewVersion: preview.previewVersion };
    for (const data of [approve, cancel]) {
      expect((await otherContext.request.post(endpoint, { data, headers: origin })).status()).toBe(
        404
      );
    }
    expect((await (await page.request.get(endpoint)).json()).status).toBe('pending');
    expect((await page.request.post(endpoint, { data: cancel, headers: origin })).ok()).toBe(true);
    expect((await page.request.post(endpoint, { data: approve, headers: origin })).status()).toBe(
      409
    );
    await page.goto(screen(attempt));
    await expect(page.getByText(/cancelled/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect', exact: true })).toHaveCount(0);
    expect((await listGrants()).filter((g: { revoked: boolean }) => !g.revoked)[0].id).toBe(
      active[0].id
    );

    const earlier = oauthQuery(repository).query;
    const later = oauthQuery(repository).query;
    for (const params of [earlier, later]) params.set('requestedMode', 'commit');
    const old = await (await page.request.get(consent(earlier))).json();
    const fresh = await (await page.request.get(consent(later))).json();
    const decision = (params: URLSearchParams, version: string) =>
      page.request.post(consent(params), {
        headers: origin,
        data: { ...approve, previewVersion: version },
      });
    expect((await decision(later, fresh.previewVersion)).ok()).toBe(true);
    expect((await decision(earlier, old.previewVersion)).status()).toBe(409);
    expect((await decision(later, fresh.previewVersion)).ok()).toBe(true);
    const current = (await listGrants()).filter((g: { revoked: boolean }) => !g.revoked);
    expect(current).toHaveLength(1);
    expect(current[0].id).not.toBe(active[0].id);
  } finally {
    await otherContext.close();
  }
});

test('a registered Web launcher carries its preselection through PKCE to the selected repository', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await waitForRequestBudget(request, 90);
  const identity = account('launcher');
  const owner = await registerBrowser(page, identity);
  const { project_id } = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'personal',
    namespace: identity.namespace,
  });
  const { query, verifier } = oauthQuery();
  const launcher = 't3x-qualification-launcher';
  query.set('client_id', launcher);
  query.set('scope', 'repository:read');
  let receivedCode = '';
  // The fixture owns the client pages. Web, consent, token exchange and MCP use the live stack.
  await page.route(callback.origin + '/connect?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.size !== 1 || !params.get('preselection')) return route.abort();
    query.set('preselection', params.get('preselection')!);
    return route.fulfill({
      status: 302,
      headers: { location: issuer + '/settings/agent-access/authorize?' + query },
    });
  });
  await page.route(callback.href + '?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('iss') !== issuer || params.get('state') !== query.get('state'))
      return route.abort();
    receivedCode = params.get('code') ?? '';
    return route.fulfill({ body: 'Returned to launcher' });
  });
  await page.goto(issuer + '/settings/agent-access');
  await page.getByText('Choose a repository and branch first').click();
  await page.getByRole('combobox', { name: 'Repository' }).selectOption(project_id);
  await page.getByRole('combobox', { name: 'Agent', exact: true }).selectOption(launcher);
  await page.getByRole('button', { name: 'Continue in client' }).click();
  await expect(page.getByRole('heading', { name: /Connect Qualification Launcher/ })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Which project?' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText('Returned to launcher')).toBeVisible();
  const exchange = await request.post(issuer + '/api/mcp-oauth/token', {
    form: {
      grant_type: 'authorization_code',
      client_id: launcher,
      code: receivedCode,
      code_verifier: verifier,
      resource: resource.href,
      redirect_uri: callback.href,
    },
  });
  expect(exchange.status()).toBe(200);
  const { access_token, scope } = await exchange.json();
  expect(scope).toBe('repository:read');
  const client = await connectBearer(access_token);
  try {
    expect(await invoke(client, 't3x_context', {})).toMatchObject({
      project_id,
      transition_scopes: ['transition:inspect'],
    });
  } finally {
    await client.close();
  }
});

test('reopen a fixed Review after its owner approves and commits on the Web', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
    await waitForRequestBudget(request, 90);
  const identity = account('web-review');
  const owner = await registerBrowser(page, identity);
  const { project_id } = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'web-review',
    namespace: identity.namespace,
  });
  const workspace = 'first-schema-review';
  await initializeQualificationSchema(
    owner.actor,
    project_id,
    workspace,
    await owner.evidence(project_id)
  );
  await page.goto(`${issuer}/${identity.namespace}/web-review/workspace-shell?draft=${workspace}`);
  const preparing = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/authoring/reviews')
  );
  const panel = await openDraft(page);
  await panel.getByRole('button', { name: 'Review', exact: true }).click();
  const prepared = await preparing;
  expect(prepared.ok()).toBe(true);
  const fixed = panel.getByRole('link', { name: 'Open in Reviews' });
  await expect(fixed).toHaveAttribute('href', /\/reviews\/\d+(?:\?|$)/);
  const url = new URL((await fixed.getAttribute('href'))!, page.url()).href;
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/transition/decide')
  );
  await page.getByRole('button', { name: 'Commit', exact: true }).click();
  const decision = await response;
  expect(decision.ok()).toBe(true);
  const commit = (await decision.json()).data.review_snapshot.objects.commit.digest as string;
  await page.goto(url);
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View in History' })).toHaveAttribute(
    'href',
    new RegExp(encodeURIComponent(commit))
  );
  await expect(page.getByRole('button', { name: 'Commit', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Request changes' })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('fixed-review-after-web-commit.png') });
});

test('native Codex registration keeps read-only access through exchange and disconnect', async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  await waitForRequestBudget(request, 'fresh');
  const identity = account('native');
  const owner = await registerBrowser(page, identity);
  const { project_id } = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'native-project',
    namespace: identity.namespace,
  });
  const settings = issuer + '/settings/agent-access';
  await page.goto(settings);
  await expect(page.getByText(resource.href, { exact: true })).toBeVisible();
  await page.getByText('Advanced OAuth settings').click();
  await expect(page.getByText('repository:read', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('mcp-url.png'), fullPage: true });
  await page.getByRole('button', { name: 'Use Codex CLI' }).click();
  await expect(page.getByText('codex mcp add t3x-remote --url ' + resource.href)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('codex-setup.png'), fullPage: true });

  // Reproduce the public native client's request. Only the return page is a fixture.
  const metadata = await (
    await request.get(issuer + '/.well-known/oauth-authorization-server')
  ).json();
  expect(metadata).toMatchObject({
    issuer,
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ['none'],
  });
  const native = 'https://chatgpt.com/oauth/codex/client.json';
  const { query, verifier } = oauthQuery();
  const redirect = callback.origin + '/callback';
  query.set('client_id', native);
  query.set('redirect_uri', redirect);
  query.set('scope', 'repository:read repository:prepare repository:commit');
  let code = '';
  await page.route(redirect + '?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('iss') !== issuer || params.get('state') !== query.get('state'))
      return route.abort();
    code = params.get('code') ?? '';
    return route.fulfill({ body: 'Returned to native client' });
  });
  await page.goto(metadata.authorization_endpoint + '?' + query);
  await expect(page.getByRole('heading', { name: 'Connect Codex to T3X' })).toBeVisible();
  const access = page.getByRole('combobox', { name: 'State', exact: true });
  await expect(access).toHaveValue('write');
  await expect(page.getByRole('radio', { name: /^Selected projects/ })).toBeChecked();
  await page.getByRole('checkbox', { name: 'native-project' }).check();
  await access.selectOption('read');
  const connect = page.getByRole('button', { name: 'Connect', exact: true });
  await expect(connect).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('codex-consent.png'), fullPage: true });
  await connect.click();
  await expect(page.getByText('Returned to native client')).toBeVisible();
  const exchange = await request.post(metadata.token_endpoint, {
    form: {
      grant_type: 'authorization_code',
      client_id: native,
      code,
      code_verifier: verifier,
      resource: resource.href,
      redirect_uri: redirect,
    },
  });
  expect(exchange.status()).toBe(200);
  const token = await exchange.json();
  expect(token.scope).toBe('repository:read');
  const client = await connectBearer(token.access_token);
  try {
    expect(await invoke(client, 't3x_context', {})).toMatchObject({
      actor_kind: 'agent',
      project_id,
      transition_scopes: ['transition:inspect'],
    });
    expect(await invoke(client, 't3x_query', { target: 'branches', project_id })).toMatchObject([
      { name: 'main' },
    ]);
    const write = await client.call('t3x_open_workspace', {
      project_id,
      ref: 'main',
      expected_head: null,
      request_id: randomUUID(),
    });
    expect(write.isError).toBe(true);
    expect(JSON.parse(write.content[0]?.text ?? '{}')).toMatchObject({
      error: { status: 403 },
    });
    await page.goto(settings);
    const apps = page.getByRole('region', { name: 'Connected apps' });
    await expect(apps.getByText(/native-project · Read/)).toBeVisible();
    await apps.getByRole('button', { name: 'Disconnect Codex' }).click();
    await expect(apps).toHaveCount(0);
    await expect(client.call('t3x_context', {})).rejects.toMatchObject({ code: 401 });
  } finally {
    await client.close();
  }
});
