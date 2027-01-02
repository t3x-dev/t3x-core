import { type DraftDocument, placeDraftOperations, writtenDocument } from '@t3x-dev/application';
import { applyNativeYOps, createRepositorySemanticState, yvalueToTrees } from '@t3x-dev/core';
import {
  type AnyDB,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertPersonalNamespace,
  listDraftMoves,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';
import { readWorkspaceAuthoring } from '../lib/workspace-authoring';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { projectRoutes } from '../routes/projects.openapi';
import { workspaceAuthoringRoutes } from '../routes/workspace-authoring.openapi';
import { setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

const owner = 'user_edits';
const path = 'trip_plan/trip.yaml/end';
const storedPath = 'content/trees/[key=trip_plan]/children/[key=trip.yaml]/slots/end';

describe('an edit in a project that started from a template', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const app = new Hono();
  app.use('*', async (c, next) => {
    c.set('apiKey', {
      id: `ak_${owner}`,
      user_id: owner,
      project_id: null,
      principal_kind: 'human',
      transition_scopes: ['transition:inspect', 'transition:propose'],
      key_prefix: 'test',
      name: 'test',
    });
    return next();
  });
  app.route('/', projectRoutes);
  app.route('/', workspaceAuthoringRoutes);

  const post = async (url: string, body: unknown) => {
    const response = await app.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...(await response.json()) };
  };
  async function trip(name: string) {
    const { data } = await post('/v1/projects', {
      name,
      template: { name: 't3x/trip-plan', version: '1.1.0', with_content: true },
    });
    const scope = {
      projectId: data.project_id as string,
      workspaceId: `workspace_branch:main:human:${owner}`,
    };
    const view = await readWorkspaceAuthoring(db, scope);
    const url = `/v1/projects/${scope.projectId}/workspaces/${encodeURIComponent(scope.workspaceId)}/authoring/actions`;
    const edit = (request_id: string, operations: unknown[]) =>
      post(url, {
        request_id,
        expected_workspace_revision: view.workspaceRevision,
        expected_revision: view.compositionRevision,
        expected_ref_head: view.basis.refHead,
        operations,
      });
    return { scope, edit };
  }

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    ({ db, cleanup } = await setupTestDB());
    await db.insert(users).values([{ id: owner }]);
    await insertPersonalNamespace(db, { slug: 'edits-owner', ownerUserId: owner });
    await ensureBuiltInYSchemaArtifacts(db);
  });
  afterAll(async () => {
    if (originalAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuth;
    await cleanup?.();
  });

  it('lands in the value that pages show, and a retry is the same edit', async () => {
    const { scope, edit } = await trip('Lands');
    const operations = [{ set: { path, value: '2027-04-14' } }];
    expect(await edit('end', operations)).toMatchObject({
      status: 200,
      data: { kind: 'published' },
    });
    expect(await edit('end', operations)).toMatchObject({ status: 200, data: { kind: 'reused' } });
    expect(await edit('end', [{ set: { path, value: 'other' } }])).toMatchObject({ status: 409 });

    const view = await readWorkspaceAuthoring(db, scope);
    expect(view.actions[0]!.operations).toEqual([
      { set: `/${storedPath}`, to: '2027-04-14', was: '2027-04-13' },
    ]);
    expect(Object.keys(view.current as object).sort()).toEqual(['content', 'domain', 'version']);
    expect(view.writtenChanges).toEqual([{ path, before: '2027-04-13', after: '2027-04-14' }]);
  });

  it('saves where a file moved beside the edit, and a retry saves it once', async () => {
    const { scope, edit } = await trip('Moves');
    const operations = [{ move: { from: 'trip.yaml', to: 'plans/trip.yaml' } }];
    expect(await edit('move', operations)).toMatchObject({ data: { kind: 'published' } });
    expect(await edit('move', operations)).toMatchObject({ data: { kind: 'reused' } });
    expect([...(await listDraftMoves(db, scope))]).toEqual([
      ['move', [{ from: ['trip_plan', 'trip.yaml'], to: ['trip_plan', 'plans', 'trip.yaml'] }]],
    ]);
    const shown = [{ from: 'trip_plan/trip.yaml', to: 'trip_plan/plans/trip.yaml' }];
    const view = await readWorkspaceAuthoring(db, { ...scope, actionId: 'move' });
    expect(view.moves).toEqual(shown);
    expect(view.selected!.moves).toEqual(shown);
  });

  it('answers a repeated edit without a change the same way', async () => {
    const { edit } = await trip('Same');
    const operations = [{ set: { path, value: '2027-04-13' } }];
    for (let turn = 0; turn < 2; turn++)
      expect(await edit('same', operations)).toMatchObject({
        status: 200,
        data: { kind: 'no_change' },
      });
  });

  it('saves nothing when no page would show the value', async () => {
    const { scope, edit } = await trip('Refused');
    for (const wrong of [
      'trip/end',
      'content/trees/[key=trip_plan]/trip.yaml/end',
      'content/end',
    ]) {
      const { status, error } = await edit(`wrong:${wrong}`, [
        { set: { path: wrong, value: '2027-04-14' } },
      ]);
      expect({ status, code: error?.code }).toEqual({ status: 400, code: 'INVALID_REQUEST' });
      expect(error.message).toMatch(/Nothing was saved/);
    }
    expect((await readWorkspaceAuthoring(db, scope)).compositionRevision).toBe(0);
    const { head } = await getTransitionRefHead(db, {
      projectId: scope.projectId,
      refName: 'main',
    });
    expect(await getVerifiedTransitionCommitGraph(db, scope.projectId, head!)).toBeTruthy();
  });

  it.each(
    schemaEcosystemStarters.map(({ canonicalName, starter }) => [canonicalName, starter] as const)
  )('finds every value of %s', (_name, starter) => {
    const written = { doc: starter } as unknown as DraftDocument;
    const stored = createRepositorySemanticState({
      trees: yvalueToTrees(written as never),
      relations: [],
    }).value as unknown as DraftDocument;
    const paths: string[] = [];
    const visit = (value: unknown, at: string) => {
      if (value !== null && typeof value === 'object' && !Array.isArray(value))
        for (const [key, item] of Object.entries(value))
          visit(item, `${at}/${JSON.stringify(key)}`);
      else paths.push(at);
    };
    visit(starter, 'doc');
    expect(paths.length).toBeGreaterThan(0);
    for (const target of paths) {
      const operations = [{ set: { path: target, value: 'changed' } }] as never[];
      const [placed, expected] = [
        applyNativeYOps(stored as never, placeDraftOperations(stored, operations)),
        applyNativeYOps(written as never, operations),
      ];
      expect(placed.ok && expected.ok).toBe(true);
      expect(writtenDocument(placed.doc as DraftDocument)).toEqual(expected.doc);
    }
  });
});
