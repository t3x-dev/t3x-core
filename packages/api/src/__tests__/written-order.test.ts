import type { DraftYOp } from '@t3x-dev/application';
import {
  type AnyDB,
  findWorkspaceDraft,
  findWrittenFieldOrder,
  getTransitionRefHead,
  insertPersonalNamespace,
  upsertWorkspaceDraft,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fieldOrderAfter } from '../lib/edited-field-order';
import { type FieldOrder, orderDocument } from '../lib/field-order';
import {
  resolveCompatibilityTransitionWriteAuthority,
  transitionApiKey,
} from '../lib/transition-authority';
import { initializeWorkspaceAuthoring, readWorkspaceAuthoring } from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { FILES_ROOT_KEY } from '../lib/workspace-starter-schema';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { commitRoutes } from '../routes/commits.openapi';
import { projectFileRoutes } from '../routes/project-files.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { workspaceAuthoringRoutes } from '../routes/workspace-authoring.openapi';
import { setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

const owner = 'user_order';
// A list after a part, which a project with parts stores in two places.
const novel = {
  working_title: 'The lamp keeper',
  premise: 'A keeper finds letters.',
  characters: { mara: { role: 'Keeper', age: 41 }, eli: { role: 'Sailor', age: 30 } },
  chapters: [{ name: 'Fog', beats: ['a', 'b'] }],
};
const meeting = {
  when: '2027-01-05',
  attendees: ['Mia', 'Ben'],
  decisions: [{ what: 'Ship it', by: 'Mia' }],
  actions: { ben: { task: 'Write notes', due: '2027-01-08' } },
};

describe('the order people wrote names in', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const apiKey = {
    id: `ak_${owner}`,
    user_id: owner,
    project_id: null,
    principal_kind: 'human' as const,
    transition_scopes: ['transition:inspect' as const, 'transition:propose' as const],
    key_prefix: 'test',
    name: 'test',
  };
  let granted: ReturnType<typeof transitionApiKey>;
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.set('apiKey', apiKey);
    granted = transitionApiKey(c);
    return next();
  });
  for (const routes of [projectRoutes, workspaceAuthoringRoutes, projectFileRoutes, commitRoutes])
    app.route('/', routes);

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    ({ db, cleanup } = await setupTestDB());
    await db.insert(users).values([{ id: owner }]);
    await insertPersonalNamespace(db, { slug: 'order-owner', ownerUserId: owner });
    await ensureBuiltInYSchemaArtifacts(db);
  });
  afterAll(async () => {
    if (originalAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuth;
    await cleanup?.();
  });

  const post = async (url: string, body: unknown) => {
    const response = await app.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };

  /** A blank project keeps plain names. One from a template keeps trees. */
  async function start(kind: 'blank' | 'template') {
    const { data } = await post('/v1/projects', {
      name: `Order-${kind}-${Math.random().toString(36).slice(2, 8)}`,
      ...(kind === 'template'
        ? { template: { name: 't3x/trip-plan', version: '1.1.0', with_content: true } }
        : {}),
    });
    const projectId = data.project_id as string;
    const workspaceId = `workspace_branch:main:human:${owner}`;
    const scope = { projectId, workspaceId };
    const actor = { kind: 'human' as const, id: `user:${owner}` };
    if (kind === 'blank') {
      const draft = await upsertWorkspaceDraft(db, {
        project_id: projectId,
        workspace_id: workspaceId,
        title: 'Main workspace',
        target_branch: 'main',
        owner: { kind: 'human', id: owner },
        workspace_state: { id: workspaceId, projectId, targetBranch: 'main', schemaBindings: [] },
      });
      await initializeWorkspaceAuthoring(db, {
        ...scope,
        expectedWorkspaceRevision: draft.revision,
        expectedRefHead: null,
        actionId: 'open',
        actor,
      });
    }
    let count = 0;
    const edit = async (...operations: unknown[]) => {
      const view = await readWorkspaceAuthoring(db, scope);
      const result = await post(
        `/v1/projects/${projectId}/workspaces/${encodeURIComponent(workspaceId)}/authoring/actions`,
        {
          request_id: `edit-${++count}`,
          expected_workspace_revision: view.workspaceRevision,
          expected_revision: view.compositionRevision,
          expected_ref_head: view.basis.refHead,
          operations,
        }
      );
      expect(result.error).toBeUndefined();
    };
    const commit = async () => {
      const { principal, policyBinding } = await resolveCompatibilityTransitionWriteAuthority({
        db,
        apiKey: granted,
        projectId,
        refName: 'main',
      });
      const ready = await readWorkspaceAuthoring(db, scope);
      const { view } = await prepareWorkspaceAuthoringReview({
        ...scope,
        db,
        requestId: `review-${++count}`,
        actor: principal.actor,
        expectedRevision: ready.compositionRevision,
        expectedWorkspaceRevision: ready.workspaceRevision,
        expectedRefHead: ready.basis.refHead,
        reason: 'Order',
      });
      const { commit: made } = await decideWorkspaceTransition(db, {
        ...scope,
        transitionId: view.transitionId,
        actor: principal.actor,
        policyBinding,
        outcome: 'accepted',
        precondition: {
          ...view.precondition,
          statementDigests: [...view.precondition.statementDigests],
          policyDigest: view.precondition.policyDigest!,
        },
      });
      expect(made).toBeTruthy();
    };
    const shown = async (path: string) => {
      const response = await app.request(
        `/v1/projects/${projectId}/file?${new URLSearchParams({ path })}`
      );
      return (await response.json()).data?.value;
    };
    return { ...scope, edit, commit, shown };
  }

  it.each([
    'blank',
    'template',
  ] as const)('stays in a %s project, also after a move', async (kind) => {
    const { projectId, workspaceId, edit, commit, shown } = await start(kind);
    const root = kind === 'template' ? 'trip_plan/' : `${FILES_ROOT_KEY}/`;
    const text = (value: unknown) => JSON.stringify(value);
    await edit({ set: { path: `${root}novel.yaml`, value: novel } });
    await edit({ set: { path: `${root}notes.yaml`, value: meeting } });
    await edit({ set: { path: `${root}secret.yaml`, value: { taken_back: true } } });
    await edit({ unset: { path: `${root}secret.yaml` } });
    // Nothing is kept for the project before the change is committed.
    expect(await findWrittenFieldOrder(db, projectId)).toEqual(
      kind === 'blank' ? null : expect.any(Array)
    );
    expect(text(await findWrittenFieldOrder(db, projectId))).not.toContain('working_title');
    await commit();
    expect(text(await findWrittenFieldOrder(db, projectId))).not.toContain('taken_back');
    expect(text(await shown(`${root}novel.yaml`))).toBe(text(novel));
    expect(text(await shown(`${root}notes.yaml`))).toBe(text(meeting));

    const { head } = await getTransitionRefHead(db, { projectId, refName: 'main' });
    const query = new URLSearchParams({ project_id: projectId, format: 'markdown' });
    const page = await app.request(`/v1/commits/${encodeURIComponent(head!)}/export?${query}`);
    const { content } = (await page.json()).data;
    expect(content.search(/working title/i)).toBeLessThan(content.search(/premise/i));

    await edit({ rename: { path: `${root}novel.yaml`, to: 'book.yaml' } });
    await edit({ move: { from: `${root}notes.yaml`, to: `${root}archive/first.yaml` } });
    await edit({ set: { path: `${root}book.yaml/premise`, value: 'Changed.' } });
    const draft = await findWorkspaceDraft(db, projectId, workspaceId);
    expect(draft?.workspace_state?.fieldOrder).toBeTruthy();
    await commit();
    expect(text(await shown(`${root}book.yaml`))).toBe(text({ ...novel, premise: 'Changed.' }));
    expect(text(await shown(`${root}archive/first.yaml`))).toBe(text(meeting));
  });

  it.each([
    'blank',
    'template',
  ] as const)('stays when a %s project goes back to a commit', async (kind) => {
    const { projectId, workspaceId, edit, commit, shown } = await start(kind);
    const root = kind === 'template' ? 'trip_plan/' : `${FILES_ROOT_KEY}/`;
    await edit({ set: { path: `${root}novel.yaml`, value: novel } });
    await edit({ set: { path: `${root}notes.yaml`, value: meeting } });
    await commit();
    const { head: older } = await getTransitionRefHead(db, { projectId, refName: 'main' });
    await edit({ set: { path: `${root}novel.yaml/premise`, value: 'Changed.' } });
    await edit({ unset: { path: `${root}notes.yaml` } });
    await commit();
    const now = await readWorkspaceAuthoring(db, { projectId, workspaceId });
    const back = await post(
      `/v1/projects/${projectId}/workspaces/${encodeURIComponent(workspaceId)}/authoring/content-restores`,
      {
        request_id: 'back',
        source_commit_digest: older,
        expected_workspace_revision: now.workspaceRevision,
        expected_ref_head: now.basis.refHead,
      }
    );
    expect(back.data).toMatchObject({ kind: 'published', sourceCommitDigest: older });
    // Going back fills the draft. The branch moves with the commit after it.
    const { head } = await getTransitionRefHead(db, { projectId, refName: 'main' });
    expect(head).toBe(now.basis.refHead);
    await commit();
    expect(JSON.stringify(await shown(`${root}novel.yaml`))).toBe(JSON.stringify(novel));
    expect(JSON.stringify(await shown(`${root}notes.yaml`))).toBe(JSON.stringify(meeting));
  });

  it('keeps names in place in an older project where nothing was written down', () => {
    const add = [{ set: { path: 'notes/aim', value: 1 } }] as DraftYOp[];
    expect(fieldOrderAfter({ notes: { when: 1, budget: 2 } }, add, [])).toEqual([
      ['notes', [['budget'], ['when'], ['aim']]],
    ]);
  });

  it('puts a new name last and leaves an edit that fails out', () => {
    const before: FieldOrder = [['when'], ['attendees']];
    const document = { attendees: ['Mia'], when: 'Monday' };
    const add = [{ set: { path: 'budget', value: 1 } }] as DraftYOp[];
    expect(fieldOrderAfter(document, add, before)).toEqual([['when'], ['attendees'], ['budget']]);
    const broken = [{ rename: { path: 'missing', to: 'x' } }] as DraftYOp[];
    expect(fieldOrderAfter(document, broken, before)).toBe(before);
    expect(JSON.stringify(orderDocument(document, before))).toBe(
      '{"when":"Monday","attendees":["Mia"]}'
    );
  });
});
