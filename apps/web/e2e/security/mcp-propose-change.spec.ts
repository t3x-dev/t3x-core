import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import {
  account,
  authoringScopes,
  initializeQualificationSchema,
  invoke,
  type Mcp,
  mcpClient,
  mintDirect,
  registerBrowser,
} from '../fixtures/mcp-qualification';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test.skip(
  process.env.T3X_E2E_AUTH_ENABLED !== '1' || process.env.T3X_E2E_MCP_PHASE !== 'propose-change',
  'Requires the isolated authentication-enabled MCP propose-change phase.'
);

interface Proposal {
  status: string;
  review_page: string;
  changes: string[];
  includes_earlier_changes?: boolean;
  project_id: string;
  workspace_id: string;
  transition_id: string;
  snapshot_id: string;
}

const prd = {
  title: 'Trip planner',
  summary: { problem: 'Plans get lost', audience: 'Travellers', outcome: 'One clear plan' },
  requirements: {
    core: { title: 'Keep the plan', priority: 'must', acceptance: ['Read the plan'] },
  },
};

// A connected app gets a policy when a person authorizes it. A plain agent key needs one on the branch.
const any = { mode: 'any' };
const claim = {
  allowedModes: ['authored', 'inferred', 'stated', 'unspecified'],
  minimumEvidence: 0,
  humanConfirmation: 'not_required',
};
const allow = { issuers: any, tools: any, environments: any };
const policy = {
  schema: 't3x.dev/acceptance-policy/v1',
  version: 1,
  authorization: {
    decide: { actors: any },
    override: {
      actors: { mode: 'one_of', values: [{ kind: 'human', id: 'user:no-override-fixture' }] },
    },
    allowSelfApproval: false,
  },
  claims: { intent: claim, rationale: claim },
  checks: {
    replay: allow,
    validation: { ...allow, requirement: 'optional', profiles: any, schemas: any, contexts: any },
    humanConfirmation: { issuers: any },
  },
  override: {
    allowClaimFailures: false,
    allowFailedValidation: false,
    allowMissingHumanConfirmation: false,
    allowMissingValidation: false,
  },
};

test('an app proposes in one call and only a person changes the branch', async ({ page }) => {
  test.setTimeout(120000);
  const person = account('propose');
  const owner = await registerBrowser(page, person);
  const { project_id } = await owner.actor<{ project_id: string }>('POST', '/projects', {
    name: 'propose-change',
  });
  const material = await owner.evidence(project_id);
  await initializeQualificationSchema(owner.actor, project_id, 'propose-first', material);

  const profile = 'read-only,workspace,workspace:write,transitions,transitions:prepare';
  const key = await mintDirect(owner.actor, project_id, authoringScopes);
  const app = mcpClient(key.key, profile);
  const human = mcpClient(owner.session, `${profile},decision:accept,commit`);
  const { repository_path } = await owner.actor<{ repository_path?: string }>(
    'GET',
    `/projects/${project_id}`
  );
  const repository = (repository_path ?? `${person.namespace}/propose-change`).replace(/^\//, '');
  const head = async () =>
    (
      await invoke<{ head_commit_hash: string | null }>(human, 't3x_resolve_repository', {
        repository,
        ref: 'main',
      })
    ).head_commit_hash;
  const change = (operations: Array<Record<string, unknown>>, extra = {}) => ({
    repository,
    request_id: randomUUID(),
    operations,
    quote: 'Yes, do that.',
    ...extra,
  });
  const propose = (client: Mcp, args: Record<string, unknown>) =>
    invoke<Proposal>(client, 't3x_propose_change', args);
  const approve = async ({ transition_id }: Proposal) => {
    const expected_head = await head();
    const transition = { project_id, transition_id };
    const { view } = await invoke<{ view: { precondition: Record<string, unknown> } }>(
      human,
      'inspect_transition',
      transition
    );
    const { decision_digest } = await invoke<{ decision_digest: string }>(
      human,
      'decide_transition',
      {
        ...transition,
        request_id: randomUUID(),
        outcome: 'accepted',
        precondition: view.precondition,
      }
    );
    await invoke(human, 'commit_transition', {
      ...transition,
      request_id: randomUUID(),
      decision_digest,
      expected_head,
    });
  };

  try {
    await Promise.all([app.connect(), human.connect()]);
    expect((await app.list()).tools.map(({ name }) => name)).toContain('t3x_propose_change');

    // The person's credential sets up the first version with the same call.
    const first = await propose(human, change([{ set: { path: 'prd', value: prd } }]));
    expect(await head()).toBeNull();
    await approve(first);
    const base = await head();
    expect(base).not.toBeNull();
    await owner.actor('PUT', `/projects/${project_id}/transition-policy-binding`, {
      ref_name: 'main',
      uri: 't3x://policies/mcp-propose-change/v1',
      policy,
    });

    const outcome = change(
      [{ set: { path: 'prd/summary/outcome', value: 'One shared plan' } }],
      { quote: 'Make it one shared plan.' }
    );
    const proposal = await propose(app, outcome);
    expect(proposal.status).toBe('needs_decision');
    expect(proposal.review_page).toContain(`/${repository}/reviews/`);
    expect(proposal.changes).toEqual([
      expect.stringMatching(/^~ .*outcome.*: One clear plan → One shared plan$/),
    ]);
    expect(await head()).toBe(base);

    // The same request again gives the same Review, not a second one.
    expect(await propose(app, outcome)).toMatchObject({
      transition_id: proposal.transition_id,
      snapshot_id: proposal.snapshot_id,
    });
    const activity = await invoke<WorkspaceAuthoringView>(app, 't3x_query', {
      target: 'workspace_activity',
      project_id,
      id: proposal.workspace_id,
    });
    expect(activity.actions).toHaveLength(1);
    expect(activity.actions[0]).toMatchObject({
      channel: 'mcp',
      reportedSource: { quote: 'Make it one shared plan.' },
    });

    const second = await propose(
      app,
      change([{ set: { path: 'prd/summary/audience', value: 'Families' } }])
    );
    expect(second.includes_earlier_changes).toBe(true);
    expect(second.changes).toHaveLength(2);
    await approve(second);
    const approved = await head();
    expect(approved).not.toBe(base);

    // The commit keeps what was asked, for the app and on the page.
    const read = await invoke<{ asked: unknown[] }>(app, 't3x_read', {
      action: 'commit',
      repository,
      ref: 'main',
    });
    expect(read.asked).toEqual([
      { words: 'same', sources: [{ quote: 'Make it one shared plan.' }] },
      { words: 'same', sources: [{ quote: 'Yes, do that.' }] },
    ]);
    await page.goto(`/${repository}/history?commit=${encodeURIComponent(approved!)}`);
    await page.getByText('One shared plan').first().click();
    await expect(page.getByText('Same words as in the commit').first()).toBeVisible();

    // The person takes the words out. The commit stays, and says so to everyone.
    await page.getByRole('button', { name: 'Remove words' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove words' }).click();
    await expect(page.getByText(/Words removed by/).first()).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await head()).toBe(approved);
    const after = await invoke<{ asked: { words: string }[] }>(app, 't3x_read', {
      action: 'commit',
      repository,
      ref: 'main',
    });
    expect(after.asked.map(({ words }) => words).sort()).toEqual(['removed', 'same']);

    // A person's unfinished edit is never swept into a Review without asking.
    const { workspace_id } = await invoke<{ workspace_id: string }>(human, 't3x_open_workspace', {
      project_id,
      ref: 'main',
      expected_head: approved,
      request_id: randomUUID(),
    });
    const draft = await owner.actor<WorkspaceAuthoringView>(
      'GET',
      `/projects/${project_id}/workspaces/${workspace_id}/authoring`
    );
    await owner.actor(
      'POST',
      `/projects/${project_id}/workspaces/${workspace_id}/authoring/actions`,
      {
        request_id: randomUUID(),
        expected_workspace_revision: draft.workspaceRevision,
        expected_revision: draft.compositionRevision,
        expected_ref_head: draft.basis.refHead,
        operations: [{ set: { path: 'prd/title', value: 'Unfinished title' } }],
      }
    );
    const mixed = change([{ set: { path: 'prd/summary/problem', value: 'Plans go stale' } }]);
    const refused = await app.call('t3x_propose_change', mixed);
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.content[0]?.text ?? '{}').error.code).toBe('DRAFT_HAS_OTHER_EDITS');
    const agreed = await propose(app, { ...mixed, include_existing_edits: true });
    expect(agreed.changes).toHaveLength(2);
    expect(await head()).toBe(approved);
  } finally {
    await Promise.all([app.close(), human.close()]);
  }
});
