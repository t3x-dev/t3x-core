/**
 * T3xClient Tests
 *
 * Tests the HTTP client with injectable mock fetch.
 */

import { describe, expect, it, vi } from 'vitest';
import { createClient, T3xApiError, T3xClient } from '../client.js';
import type { StatusResponse } from '../types.js';

// Helper: create a mock fetch that returns given data
function mockFetch(data: unknown, status = 200, ok = true) {
  return vi.fn(() =>
    Promise.resolve({
      ok,
      status,
      statusText: ok ? 'OK' : 'Error',
      json: () => Promise.resolve(data),
      blob: () => Promise.resolve(new Blob([JSON.stringify(data)])),
      text: () => Promise.resolve(JSON.stringify(data)),
    })
  ) as unknown as typeof fetch;
}

function successResponse<T>(data: T) {
  return { success: true, data };
}

function errorResponse(code: string, message: string) {
  return { success: false, error: { code, message } };
}

function createTestClient(fetchFn: typeof fetch) {
  return new T3xClient({
    baseUrl: 'http://localhost:8000',
    fetch: fetchFn,
  });
}

const TRANSITION_ID = `trn_${'a'.repeat(32)}`;
const SECOND_TRANSITION_ID = `trn_${'b'.repeat(32)}`;
const digest = (seed: string) => `sha256:${seed.repeat(64)}`;

function descriptor(kind: 'state' | 'effect' | 'statement' | 'commit', seed: string) {
  const schemas = {
    state: 't3x/state/v1',
    effect: 't3x/effect/v1',
    statement: 't3x/statement/v1',
    commit: 't3x/commit/v2',
  } as const;
  return { kind, schema: schemas[kind], digest: digest(seed) };
}

function actionCapability(disposition = 'allowed') {
  return { disposition, reasons: [] };
}

function unobservedCheck() {
  return {
    observation: 'no_statement_observed',
    outcomes: [],
    runs: [],
    unsupportedProfiles: [],
  };
}

function transitionGraphView() {
  return {
    schema: 't3x.dev/transition-view/v1',
    version: 1,
    mode: 'transition',
    change: {
      effect: descriptor('effect', 'c'),
      base: descriptor('state', 'd'),
      result: descriptor('state', 'e'),
      driver: {
        protocol: 't3x.dev/yops',
        protocolVersion: '1',
        specDigest: digest('f'),
      },
      operations: [],
    },
    claims: {
      proposal: descriptor('statement', 'a'),
      actor: { kind: 'human', id: 'human:test' },
      intent: { mode: 'unspecified', origin: 'not_provided', evidence: [] },
      rationale: { mode: 'unspecified', origin: 'not_provided', evidence: [] },
    },
    checks: {
      objectIntegrity: 'verified',
      observationScope: { completeness: 'complete', sources: ['project-store'] },
      replay: unobservedCheck(),
      validation: unobservedCheck(),
      runner: unobservedCheck(),
      humanConfirmation: {
        observation: 'no_statement_observed',
        runs: [],
      },
    },
    decision: { observation: 'not_supplied' },
    history: { observation: 'not_committed' },
    capabilities: {
      accept: actionCapability(),
      override: actionCapability('denied'),
      reject: actionCapability(),
      commit: actionCapability('not_applicable'),
      revert: actionCapability('not_applicable'),
    },
    audit: {
      effect: descriptor('effect', 'c'),
      proposal: descriptor('statement', 'a'),
      statements: [],
    },
  };
}

const SOURCE_ARTIFACT = {
  format: 't3x.dev/workspace-source-artifact/v1' as const,
  root_path: 'docs/device.yaml',
  resources: [
    {
      path: 'docs/device.yaml',
      material_id: 'material:source:device',
      content_hash: digest('5'),
    },
  ],
};

const SOURCE_ROOT = {
  material_id: 'material:source:root',
  content_hash: digest('6'),
};

function transitionView(overrides: Record<string, unknown> = {}) {
  return {
    transition_id: TRANSITION_ID,
    project_id: 'proj_1',
    workspace_id: 'ws_1',
    request_kind: 'structured_yops',
    request_id: 'request:transition:1',
    created_at: '2026-08-17T00:00:00.000Z',
    precondition: {
      workspace_revision: 4,
      ref_name: 'main',
      ref_head: null,
      effect_digest: digest('1'),
      proposal_digest: digest('2'),
      statement_digests: [digest('3')],
      policy_digest: digest('4'),
    },
    transition: transitionGraphView(),
    statements: [
      {
        digest: digest('3'),
        source: 'test',
        issuer: { kind: 'service', id: 'service:test' },
        request_id: 'request:verify:1',
        created_at: '2026-08-17T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('T3xClient', () => {
  // =========================================================================
  // Constructor
  // =========================================================================
  describe('constructor', () => {
    it('strips trailing slash from baseUrl', () => {
      const fn = mockFetch(successResponse({ status: 'ok' }));
      const client = new T3xClient({ baseUrl: 'http://localhost:8000/', fetch: fn });
      client.status();
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('http://localhost:8000/v1/status'),
        expect.any(Object)
      );
    });

    it('sets default Content-Type header', () => {
      const fn = mockFetch(successResponse({}));
      const client = createTestClient(fn);
      client.status();
      expect(fn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        })
      );
    });

    it('merges custom headers', () => {
      const fn = mockFetch(successResponse({}));
      const client = new T3xClient({
        baseUrl: 'http://localhost:8000',
        headers: { Authorization: 'Bearer tok' },
        fetch: fn,
      });
      client.status();
      expect(fn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok',
          }),
        })
      );
    });
  });

  // =========================================================================
  // Error handling
  // =========================================================================
  describe('error handling', () => {
    it('preserves upstream status and request ID for a non-JSON failure', async () => {
      const client = createTestClient(
        async () =>
          new Response('<html>private upstream response</html>', {
            status: 502,
            headers: { 'X-Request-Id': 'upstream-42' },
          })
      );

      await expect(client.getProject('proj_123')).rejects.toMatchObject({
        code: 'UPSTREAM_HTTP_ERROR',
        status: 502,
        requestId: 'upstream-42',
        message: 'API returned an unexpected response.',
      });
    });

    it('throws T3xApiError on non-ok response with error body', async () => {
      const fn = mockFetch(errorResponse('NOT_FOUND', 'Not found'), 404, false);
      const client = createTestClient(fn);

      await expect(client.getProject('proj_123')).rejects.toThrow(T3xApiError);
      try {
        await client.getProject('proj_123');
      } catch (e) {
        const err = e as T3xApiError;
        expect(err.code).toBe('NOT_FOUND');
        expect(err.status).toBe(404);
        expect(err.message).toBe('Not found');
      }
    });

    it('throws T3xApiError with UNKNOWN code when success is false on ok response', async () => {
      const fn = mockFetch(errorResponse('VALIDATION', 'Bad input'), 200, true);
      const client = createTestClient(fn);

      await expect(client.getProject('proj_123')).rejects.toThrow(T3xApiError);
    });

    it('preserves structured protocol details from API errors', async () => {
      const fn = mockFetch(
        {
          success: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Missing transition:inspect scope',
            details: { protocol_code: 'TRANSITION_SCOPE_DENIED' },
          },
        },
        403,
        false
      );
      const client = createTestClient(fn);

      await expect(client.inspectTransition('proj_1', 'trn_1')).rejects.toMatchObject({
        code: 'FORBIDDEN',
        status: 403,
        details: { protocol_code: 'TRANSITION_SCOPE_DENIED' },
      });
    });

    it('throws with UNKNOWN code when response is not ok and success is true', async () => {
      // Edge case: HTTP 500 but body says success:true (shouldn't happen, but defensive)
      const fn = mockFetch({ success: true, data: {} }, 500, false);
      const client = createTestClient(fn);

      await expect(client.getProject('proj_123')).rejects.toThrow(T3xApiError);
      try {
        await client.getProject('proj_123');
      } catch (e) {
        expect((e as T3xApiError).code).toBe('UNKNOWN');
      }
    });
  });

  // =========================================================================
  // Health & Status
  // =========================================================================
  describe('health', () => {
    it('calls /health directly', async () => {
      const healthData = { status: 'ok', service: 't3x-api', timestamp: '2024-01-01T00:00:00Z' };
      const fn = mockFetch(healthData);
      const client = createTestClient(fn);

      const result = await client.health();
      expect(result).toEqual(healthData);
      expect(fn).toHaveBeenCalledWith('http://localhost:8000/health', expect.any(Object));
    });

    it('unwraps success envelopes from /health', async () => {
      const healthData = { status: 'ok', service: 't3x-api', timestamp: '2024-01-01T00:00:00Z' };
      const fn = mockFetch(successResponse(healthData));
      const client = createTestClient(fn);

      const result = await client.health();
      expect(result).toEqual(healthData);
    });
  });

  describe('status', () => {
    it('calls GET /v1/status', async () => {
      const statusData: StatusResponse = {
        status: 'ok',
        version: '1.0.0',
        uptime: 100,
        database: 'connected',
        projects_count: 'empty',
      };
      const fn = mockFetch(successResponse(statusData));
      const client = createTestClient(fn);

      const result = await client.status();
      expect(result).toEqual(statusData);
      expect(fn).toHaveBeenCalledWith(
        'http://localhost:8000/v1/status',
        expect.objectContaining({ method: 'GET' })
      );
    });
  });

  describe('deployment capabilities', () => {
    const capabilities = {
      version: 1 as const,
      deployment_mode: 'self_hosted' as const,
      provider_credentials: { administration: 'local' as const },
      inference: { mode: 'direct' as const },
      identity: {
        mode: 'local' as const,
        auth_operations: ['register', 'sign_in', 'sign_out'] as const,
        account_operations: ['read', 'update'] as const,
        namespaces: true,
      },
      usage: { mode: 'telemetry' as const },
      ui_extensions: { account: true, billing: false },
    };

    it('fetches and validates the shared versioned contract', async () => {
      const fn = mockFetch(successResponse(capabilities));
      const client = createTestClient(fn);

      await expect(client.getDeploymentCapabilities()).resolves.toEqual(capabilities);
      expect(fn).toHaveBeenCalledWith(
        'http://localhost:8000/v1/deployment/capabilities',
        expect.objectContaining({ method: 'GET' })
      );
    });

    it.each([
      { ...capabilities, version: 2 },
      { ...capabilities, unexpected: 'actor-specific-data' },
      { ...capabilities, identity: { ...capabilities.identity, plan: 'pro' } },
    ])('rejects stale or expanded wire contracts', async (payload) => {
      const client = createTestClient(mockFetch(successResponse(payload)));

      await expect(client.getDeploymentCapabilities()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
  });

  // =========================================================================
  // Projects
  // =========================================================================
  describe('projects', () => {
    it('lists deleted repositories with management capabilities and namespace filtering', async () => {
      const data = {
        status: 'deleted',
        projects: [
          {
            project_id: 'deleted',
            name: 'Test',
            deleted_at: '2026-10-19T00:00:00Z',
            can_restore: true,
            can_permanently_delete: true,
          },
        ],
        limit: 10,
        offset: 0,
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      expect(
        await client.listProjects({ namespace: 'team', status: 'deleted', limit: 10 })
      ).toEqual(data);
      const url = new URL((fn.mock.calls[0] as unknown[])[0] as string);
      expect(url.searchParams.get('status')).toBe('deleted');
      expect(url.searchParams.get('namespace')).toBe('team');
    });

    it('listProjects sends GET with pagination', async () => {
      const data = { projects: [], limit: 10, offset: 0 };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      const result = await client.listProjects({ limit: 10, offset: 0 });
      expect(result).toEqual(data);
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('limit=10');
      expect(url).toContain('offset=0');
    });

    it('getProject sends GET /v1/projects/:id', async () => {
      const project = { project_id: 'proj_1', name: 'Test' };
      const fn = mockFetch(successResponse(project));
      const client = createTestClient(fn);

      const result = await client.getProject('proj_1');
      expect(result).toEqual(project);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1'),
        expect.any(Object)
      );
    });

    it('createProject sends POST', async () => {
      const project = { project_id: 'proj_new', name: 'New' };
      const fn = mockFetch(successResponse(project));
      const client = createTestClient(fn);

      const result = await client.createProject({ name: 'New' });
      expect(result).toEqual(project);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ name: 'New' }),
        })
      );
    });

    it('updateProject sends PUT', async () => {
      const fn = mockFetch(successResponse({ project_id: 'proj_1', name: 'Updated' }));
      const client = createTestClient(fn);

      await client.updateProject('proj_1', { name: 'Updated' });
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1'),
        expect.objectContaining({ method: 'PUT' })
      );
    });

    it('changeProjectVisibility sends an explicit compare-and-set command', async () => {
      const data = {
        project: { project_id: 'proj_1', name: 'Published', visibility: 'public' },
        changed: true,
        evidence_id: 'pve_1',
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      await expect(
        client.changeProjectVisibility('proj_1', {
          expected_visibility: 'private',
          visibility: 'public',
          confirm_publication: true,
        })
      ).resolves.toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/visibility'),
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({
            expected_visibility: 'private',
            visibility: 'public',
            confirm_publication: true,
          }),
        })
      );
    });

    it('deleteProject sends DELETE', async () => {
      const fn = mockFetch(successResponse(null));
      const client = createTestClient(fn);

      await client.deleteProject('proj_1');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1'),
        expect.objectContaining({ method: 'DELETE' })
      );
    });

    it('deleteProject with permanent=true adds query param', async () => {
      const fn = mockFetch(successResponse(null));
      const client = createTestClient(fn);

      await client.deleteProject('proj_1', { permanent: true });
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('permanent=true');
      expect(fn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ method: 'DELETE' })
      );
    });

    it('passes the deleted-state precondition for a permanent delete from a deleted list', async () => {
      const fn = mockFetch(successResponse(null));
      const client = createTestClient(fn);
      await client.deleteProject('proj_1', { permanent: true, onlyIfDeleted: true });
      const url = new URL((fn.mock.calls[0] as unknown[])[0] as string);
      expect(url.searchParams.get('permanent')).toBe('true');
      expect(url.searchParams.get('only_if_deleted')).toBe('true');
    });

    it('restoreProject sends POST to restore endpoint', async () => {
      const fn = mockFetch(
        successResponse({
          project_id: 'proj_1',
          name: 'Restored',
          created_at: '2024-01-01T00:00:00Z',
        })
      );
      const client = createTestClient(fn);

      const result = await client.restoreProject('proj_1');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/restore'),
        expect.objectContaining({ method: 'POST' })
      );
      expect(result.project_id).toBe('proj_1');
    });
  });

  // =========================================================================
  // Conversations
  // =========================================================================
  describe('conversations', () => {
    it('exposes Source Thread operations through the neutral capability object', async () => {
      const data = { conversations: [], limit: 20, offset: 0 };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      expect(await client.sourceThreads.list('proj_1')).toEqual(data);
      expect(Object.isFrozen(client.sourceThreads)).toBe(true);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/conversations?project_id=proj_1'),
        expect.objectContaining({ method: 'GET' })
      );
    });

    it('reads legacy YOps only through the project-scoped evidence capability', async () => {
      const data = {
        mode: 'historical_evidence',
        authoritative_for_project_state: false,
        items: [],
        page: { total: 0, limit: 50, offset: 0 },
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      await expect(
        client.sourceThreads.legacyYOpsEvidence('proj_1', 'conv_1', {
          archivedOnly: true,
          topicId: 'topic_1',
          order: 'desc',
          limit: 50,
        })
      ).resolves.toEqual(data);
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/projects/proj_1/sources/conversations/conv_1/legacy-yops');
      expect(url).toContain('archived_only=true');
      expect(url).toContain('topic_id=topic_1');
      expect(url).toContain('order=desc');
    });

    it('listConversations adds project_id to query', async () => {
      const fn = mockFetch(successResponse({ conversations: [], limit: 20, offset: 0 }));
      const client = createTestClient(fn);

      await client.listConversations('proj_1');
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('project_id=proj_1');
    });

    it('getConversation sends GET /v1/conversations/:id', async () => {
      const fn = mockFetch(successResponse({ conversation_id: 'conv_1' }));
      const client = createTestClient(fn);

      await client.getConversation('conv_1');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/conversations/conv_1'),
        expect.any(Object)
      );
    });

    it('createConversation sends POST', async () => {
      const fn = mockFetch(successResponse({ conversation_id: 'conv_new' }));
      const client = createTestClient(fn);

      await client.createConversation({ project_id: 'proj_1', title: 'New' });
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/conversations'),
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('deleteConversation sends DELETE', async () => {
      const fn = mockFetch(successResponse(null));
      const client = createTestClient(fn);

      await client.deleteConversation('conv_1');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/conversations/conv_1'),
        expect.objectContaining({ method: 'DELETE' })
      );
    });

    it('chooses who can see a conversation', async () => {
      const fetchFn = mockFetch(
        successResponse({ conversation_id: 'conv/1', visibility: 'private' })
      );
      const result = await createTestClient(fetchFn).updateConversation('conv/1', {
        visibility: 'private',
      });
      expect(result.visibility).toBe('private');
      expect(fetchFn).toHaveBeenCalledWith(
        'http://localhost:8000/v1/conversations/conv%2F1',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ visibility: 'private' }),
        })
      );
    });
  });

  describe('repository sources', () => {
    it('gets project-scoped conversation evidence with pagination', async () => {
      const source = {
        availability: { mode: 'available', reasons: [] },
        source: { type: 'conversation', id: 'conv/1', project_id: 'proj/1' },
        turns: { items: [], total: 0, limit: 20, offset: 5, completeness: 'complete' },
        revisions: [],
        evidence_selection: { mode: 'not_recorded', turn_hashes: [] },
        referring_commits: [],
      };
      const fn = mockFetch(successResponse(source));
      const client = createTestClient(fn);

      const result = await client.getConversationSourceEvidence('proj/1', 'conv/1', {
        limit: 20,
        offset: 5,
      });
      const url = (fn.mock.calls[0] as unknown[])[0] as string;

      expect(result).toEqual(source);
      expect(url).toContain('/v1/projects/proj%2F1/sources/conversations/conv%2F1');
      expect(url).toContain('limit=20');
      expect(url).toContain('offset=5');
    });
  });

  describe('repository workspaces', () => {
    it('exposes authenticated Workspace reads through a frozen capability', async () => {
      const data = {
        workspaces: [{ id: 'workspace_1', projectId: 'proj/1', revision: 3 }],
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      expect(await client.workspaces.list('proj/1')).toEqual(data);
      expect(Object.isFrozen(client.workspaces)).toBe(true);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj%2F1/workspaces'),
        expect.objectContaining({ method: 'GET' })
      );
    });

    it('gets one project-scoped Workspace projection', async () => {
      const data = {
        candidate_id: 'candidate_1',
        yops_draft_id: 'draft:1',
        workspace: { id: 'workspace/1', projectId: 'proj/1', revision: 4 },
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      expect(await client.workspaces.get('proj/1', 'workspace/1')).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj%2F1/workspaces/workspace%2F1'),
        expect.objectContaining({ method: 'GET' })
      );
    });

    it('creates a server-owned extraction proposal from immutable Source turns', async () => {
      const data = {
        candidate_id: 'candidate:abc',
        proposal: {
          schema: 't3x.dev/workspace-extraction-proposal/v1',
          operations: [],
        },
        workspace: { id: 'workspace/1', projectId: 'proj/1', revision: 5 },
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        source: { type: 'conversation' as const, id: 'conv_1', turn_hashes: ['turn_1'] },
        if_revision: 4,
      };

      expect(
        await client.workspaces.createExtractionProposal('proj/1', 'workspace/1', input)
      ).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining(
          '/v1/projects/proj%2F1/workspaces/workspace%2F1/extraction-proposals'
        ),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('reviews a Workspace Transition through the explicit review boundary', async () => {
      const precondition = {
        workspace_revision: 4,
        ref_head: null,
        effect_digest: digest('1'),
        proposal_digest: digest('2'),
        statement_digests: [digest('3')],
        policy_digest: digest('4'),
      };
      const data = {
        transition_id: TRANSITION_ID,
        transition: transitionView().transition,
        precondition,
        review_snapshot: {
          schema: 't3x.application/review-snapshot/v1',
          version: 1,
          snapshotId: 'rvs_88888888888888888888888888888888',
          snapshotDigest: digest('8'),
          createdAt: '2026-08-17T00:00:00.000Z',
          projectId: 'proj/1',
          workspaceId: 'workspace/1',
          transitionId: TRANSITION_ID,
          request: {
            kind: 'structured_yops',
            id: 'request:workspace-review',
            createdAt: '2026-08-17T00:00:00.000Z',
          },
          review: {
            digest: digest('9'),
            precondition: {
              workspaceRevision: 4,
              refName: 'main',
              refHead: null,
              effectDigest: digest('1'),
              proposalDigest: digest('2'),
              statementDigests: [digest('3')],
              policyDigest: digest('4'),
            },
          },
          objects: {
            base: { kind: 'state', schema: 't3x/state/v1', digest: digest('5') },
            result: { kind: 'state', schema: 't3x/state/v1', digest: digest('6') },
            effect: { kind: 'effect', schema: 't3x/effect/v1', digest: digest('1') },
            proposal: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('2') },
            statements: [],
          },
          transition: transitionView().transition,
        },
        change_projection: {
          schema: 't3x.application/change-projection/v1',
          version: 1,
          authoritative: false,
          source: {
            kind: 'review_snapshot',
            snapshotId: 'rvs_88888888888888888888888888888888',
            snapshotDigest: digest('8'),
            snapshotCreatedAt: '2026-08-17T00:00:00.000Z',
          },
          projectId: 'proj/1',
          workspaceId: 'workspace/1',
          transitionId: TRANSITION_ID,
          title: 'Workspace review',
          status: 'reviewing',
          review: {
            digest: digest('9'),
            refName: 'main',
            refHead: null,
            workspaceRevision: 4,
            policyDigest: digest('4'),
          },
          objects: {},
          checks: {},
          actions: {},
        },
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        content: { trees: [], relations: [] },
        why: 'Review workspace',
        if_revision: 4,
      };

      expect(await client.workspaces.reviewTransition('proj/1', 'workspace/1', input)).toEqual(
        data
      );
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj%2F1/workspaces/workspace%2F1/transition/review'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('decides a Workspace Transition through the explicit decide boundary', async () => {
      const precondition = {
        workspace_revision: 4,
        ref_head: null,
        effect_digest: digest('1'),
        proposal_digest: digest('2'),
        statement_digests: [digest('3')],
        policy_digest: digest('4'),
      };
      const data = {
        transition_id: TRANSITION_ID,
        transition: transitionView().transition,
        precondition,
        decision_digest: digest('d'),
        review_snapshot: {
          schema: 't3x.application/review-snapshot/v1',
          version: 1,
          snapshotId: 'rvs_88888888888888888888888888888888',
          snapshotDigest: digest('8'),
          createdAt: '2026-08-17T00:00:01.000Z',
          projectId: 'proj/1',
          workspaceId: 'workspace/1',
          transitionId: TRANSITION_ID,
          request: {
            kind: 'structured_yops',
            id: 'request:workspace-review',
            createdAt: '2026-08-17T00:00:00.000Z',
          },
          review: {
            digest: digest('9'),
            precondition: {
              workspaceRevision: 4,
              refName: 'main',
              refHead: null,
              effectDigest: digest('1'),
              proposalDigest: digest('2'),
              statementDigests: [digest('3')],
              policyDigest: digest('4'),
            },
          },
          objects: {
            base: { kind: 'state', schema: 't3x/state/v1', digest: digest('5') },
            result: { kind: 'state', schema: 't3x/state/v1', digest: digest('6') },
            effect: { kind: 'effect', schema: 't3x/effect/v1', digest: digest('1') },
            proposal: { kind: 'statement', schema: 't3x/statement/v1', digest: digest('2') },
            statements: [],
          },
          transition: transitionView().transition,
        },
        change_projection: {
          schema: 't3x.application/change-projection/v1',
          version: 1,
          authoritative: false,
          source: {
            kind: 'review_snapshot',
            snapshotId: 'rvs_88888888888888888888888888888888',
            snapshotDigest: digest('8'),
            snapshotCreatedAt: '2026-08-17T00:00:01.000Z',
          },
          projectId: 'proj/1',
          workspaceId: 'workspace/1',
          transitionId: TRANSITION_ID,
          title: 'Workspace review',
          status: 'committed',
          review: {
            digest: digest('9'),
            refName: 'main',
            refHead: null,
            workspaceRevision: 4,
            policyDigest: digest('4'),
          },
          objects: {},
          checks: {},
          actions: {},
        },
        workspace: { id: 'workspace/1', projectId: 'proj/1', revision: 5 },
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        transition_id: TRANSITION_ID,
        content: { trees: [], relations: [] },
        outcome: 'accepted' as const,
        precondition,
      };

      expect(await client.workspaces.decideTransition('proj/1', 'workspace/1', input)).toEqual(
        data
      );
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj%2F1/workspaces/workspace%2F1/transition/decide'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('reads immutable Workspace ReviewSnapshots through the capability facade', async () => {
      const snapshot = {
        snapshot_id: 'rvs_88888888888888888888888888888888',
        snapshot_digest: digest('8'),
        project_id: 'proj/1',
        workspace_id: 'workspace/1',
        transition_id: TRANSITION_ID,
        review_digest: digest('9'),
        supersedes_snapshot_id: null,
        supersedes_snapshot_digest: null,
        snapshot: {
          schema: 't3x.application/review-snapshot/v1',
          version: 1,
          snapshotId: 'rvs_88888888888888888888888888888888',
          snapshotDigest: digest('8'),
        },
        change_projection: {
          schema: 't3x.application/change-projection/v1',
          version: 1,
          authoritative: false,
          source: {
            kind: 'review_snapshot',
            snapshotId: 'rvs_88888888888888888888888888888888',
            snapshotDigest: digest('8'),
          },
        },
        created_at: '2026-08-17T00:00:00.000Z',
      };
      const fn = mockFetch(successResponse(snapshot));
      const client = createTestClient(fn);

      expect(
        await client.workspaces.getReviewSnapshot(
          'proj/1',
          'workspace/1',
          'rvs_88888888888888888888888888888888'
        )
      ).toEqual(snapshot);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining(
          '/v1/projects/proj%2F1/workspaces/workspace%2F1/transition/review-snapshots/rvs_88888888888888888888888888888888'
        ),
        expect.objectContaining({ method: 'GET' })
      );
    });

    it('lists and filters immutable Workspace ReviewSnapshots', async () => {
      const data = { snapshots: [] };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      expect(
        await client.workspaces.listReviewSnapshots('proj/1', 'workspace/1', {
          transition_id: TRANSITION_ID,
          limit: 20,
        })
      ).toEqual(data);
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain(
        '/v1/projects/proj%2F1/workspaces/workspace%2F1/transition/review-snapshots'
      );
      expect(url).toContain(`transition_id=${TRANSITION_ID}`);
      expect(url).toContain('limit=20');
    });

    it('gets the latest immutable Workspace ReviewSnapshot', async () => {
      const snapshot = {
        snapshot_id: 'rvs_88888888888888888888888888888888',
        snapshot_digest: digest('8'),
        project_id: 'proj/1',
        workspace_id: 'workspace/1',
        transition_id: TRANSITION_ID,
        review_digest: digest('9'),
        supersedes_snapshot_id: null,
        supersedes_snapshot_digest: null,
        snapshot: {},
        change_projection: {},
        created_at: '2026-08-17T00:00:00.000Z',
      };
      const fn = mockFetch(successResponse(snapshot));
      const client = createTestClient(fn);

      expect(
        await client.workspaces.getLatestReviewSnapshot('proj/1', 'workspace/1', {
          transition_id: TRANSITION_ID,
        })
      ).toEqual(snapshot);
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain(
        '/v1/projects/proj%2F1/workspaces/workspace%2F1/transition/review-snapshots/latest'
      );
      expect(url).toContain(`transition_id=${TRANSITION_ID}`);
    });
  });

  // =========================================================================
  // Turns
  // =========================================================================
  describe('turns', () => {
    it('appends immutable turns through the Source Thread capability', async () => {
      const turn = { turn_hash: 'sha256:new' };
      const fn = mockFetch(successResponse(turn));
      const client = createTestClient(fn);
      const input = {
        project_id: 'proj_1',
        conversation_id: 'conv_1',
        role: 'user' as const,
        content: 'Hello',
      };

      expect(await client.sourceThreads.appendTurn(input)).toEqual(turn);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/turns'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('listTurns adds conversation_id to query', async () => {
      const fn = mockFetch(successResponse({ turns: [], limit: 20, offset: 0 }));
      const client = createTestClient(fn);

      await client.listTurns('conv_1', { limit: 5 });
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('conversation_id=conv_1');
      expect(url).toContain('limit=5');
    });

    it('getTurn sends GET /v1/turns/:hash', async () => {
      const fn = mockFetch(successResponse({ turn_hash: 'sha256:abc' }));
      const client = createTestClient(fn);

      await client.getTurn('sha256:abc');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/turns/sha256:abc'),
        expect.any(Object)
      );
    });

    it('getTurnChain sends GET /v1/turns/:hash/chain', async () => {
      const fn = mockFetch(successResponse([]));
      const client = createTestClient(fn);

      await client.getTurnChain('sha256:abc');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/turns/sha256:abc/chain'),
        expect.any(Object)
      );
    });

    it('createTurn sends POST', async () => {
      const fn = mockFetch(successResponse({ turn_hash: 'sha256:new' }));
      const client = createTestClient(fn);

      await client.createTurn({
        project_id: 'proj_1',
        conversation_id: 'conv_1',
        role: 'user',
        content: 'Hello',
      });
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/turns'),
        expect.objectContaining({ method: 'POST' })
      );
    });
  });

  // =========================================================================
  // Commits
  // =========================================================================
  describe('commits', () => {
    it('listCommits sends GET /v1/projects/:id/commits with pagination', async () => {
      const fn = mockFetch(successResponse({ commits: [], limit: 20, offset: 0 }));
      const client = createTestClient(fn);

      await client.listCommits('proj_1', { limit: 10, offset: 5 });
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/projects/proj_1/commits');
      expect(url).toContain('limit=10');
      expect(url).toContain('offset=5');
    });

    it('listCommits works without pagination', async () => {
      const fn = mockFetch(successResponse({ commits: [], limit: 20, offset: 0 }));
      const client = createTestClient(fn);

      await client.listCommits('proj_1');
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/projects/proj_1/commits');
      expect(url).not.toContain('limit=');
      expect(url).not.toContain('offset=');
    });

    it('getCommit sends a project-scoped GET /v1/commits/:digest', async () => {
      const fn = mockFetch(successResponse({ digest: 'sha256:abc' }));
      const client = createTestClient(fn);

      await client.getCommit('proj_1', 'sha256:abc');
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/commits/sha256%3Aabc');
      expect(url).toContain('project_id=proj_1');
    });

    it('commitRepositoryState sends a CommitV2 POST', async () => {
      const fn = mockFetch(
        successResponse({
          digest: `sha256:${'a'.repeat(64)}`,
          ref_name: 'main',
          object: {
            schema: 't3x/commit/v2',
            parents: [],
            decision: {
              kind: 'statement',
              schema: 't3x/statement/v1',
              digest: `sha256:${'b'.repeat(64)}`,
            },
            result: {
              kind: 'state',
              schema: 't3x/state/v1',
              digest: `sha256:${'c'.repeat(64)}`,
            },
          },
        })
      );
      const client = createTestClient(fn);

      await client.commitRepositoryState({
        project_id: 'proj_1',
        content: { trees: [{ key: 'test', slots: { text: 'hello' }, children: [] }] },
        branch: 'main',
        expected_head: null,
        message: 'Initial',
      });
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/commits'),
        expect.objectContaining({ method: 'POST' })
      );
    });
  });

  // =========================================================================
  // Branches
  // =========================================================================
  describe('branches', () => {
    it('listBranches adds project_id', async () => {
      const fn = mockFetch(successResponse({ branches: [], limit: 20, offset: 0 }));
      const client = createTestClient(fn);

      await client.listBranches('proj_1');
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('project_id=proj_1');
    });

    it('getCurrentBranch sends GET /v1/branches/current', async () => {
      const fn = mockFetch(successResponse({ branch_id: 'br_1', name: 'main' }));
      const client = createTestClient(fn);

      await client.getCurrentBranch('proj_1');
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/branches/current');
      expect(url).toContain('project_id=proj_1');
    });

    it('createBranch sends POST', async () => {
      const fn = mockFetch(successResponse({ branch_id: 'br_new', name: 'feature' }));
      const client = createTestClient(fn);

      await client.createBranch({ project_id: 'proj_1', name: 'feature' });
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/branches'),
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('switchBranch sends POST /v1/branches/switch', async () => {
      const fn = mockFetch(successResponse({ branch_id: 'br_1', name: 'feature' }));
      const client = createTestClient(fn);

      await client.switchBranch('proj_1', 'feature');
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/branches/switch'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ project_id: 'proj_1', branch_name: 'feature' }),
        })
      );
    });
  });

  // =========================================================================
  // Diff
  // =========================================================================
  describe('diff', () => {
    it('twoWayDiff sends POST /v1/diff/two-way', async () => {
      const fn = mockFetch(
        successResponse({ changes: [], stats: { added: 0, removed: 0, modified: 0 } })
      );
      const client = createTestClient(fn);

      await client.twoWayDiff({ base_commit_hash: 'sha256:a', target_commit_hash: 'sha256:b' });
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/diff/two-way'),
        expect.objectContaining({ method: 'POST' })
      );
    });
  });

  // =========================================================================
  // Export
  // =========================================================================
  describe('export', () => {
    it('exportCfpack returns Blob', async () => {
      const fn = mockFetch({ version: '1.0.0' });
      const client = createTestClient(fn);

      const result = await client.exportCfpack({ project_id: 'proj_1' });
      expect(result).toBeInstanceOf(Blob);
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/export/cfpack');
      expect(url).toContain('project_id=proj_1');
    });

    it('exportCfpack throws on failure', async () => {
      const fn = mockFetch({}, 500, false);
      const client = createTestClient(fn);

      await expect(client.exportCfpack({ project_id: 'proj_1' })).rejects.toThrow(T3xApiError);
    });

    it('exportLedger returns string', async () => {
      const fn = mockFetch({ type: 'project' });
      const client = createTestClient(fn);

      const result = await client.exportLedger({ project_id: 'proj_1' });
      expect(typeof result).toBe('string');
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/export/ledger');
    });

    it('exportLedger throws on failure', async () => {
      const fn = mockFetch({}, 404, false);
      const client = createTestClient(fn);

      await expect(client.exportLedger({ project_id: 'proj_1' })).rejects.toThrow(T3xApiError);
    });
  });

  // =========================================================================
  // Generation
  // =========================================================================
  describe('generation', () => {
    it('uses the compatibility route through the neutral Generation capability', async () => {
      const response = { content: 'Hi', model: 'gpt-5' };
      const fn = mockFetch(successResponse(response));
      const client = createTestClient(fn);

      expect(
        await client.generation.complete({ messages: [{ role: 'user', content: 'Hello' }] })
      ).toEqual(response);
      expect(Object.isFrozen(client.generation)).toBe(true);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/chat'),
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('preserves chat() as a compatibility alias', async () => {
      const response = { content: 'Hi', model: 'gpt-5' };
      const fn = mockFetch(successResponse(response));
      const client = createTestClient(fn);

      expect(await client.chat({ messages: [{ role: 'user', content: 'Hello' }] })).toEqual(
        response
      );
    });

    it('returns the provider catalog shape implemented by the API', async () => {
      const catalog = { providers: ['openai'], default: 'openai' };
      const fn = mockFetch(successResponse(catalog));
      const client = createTestClient(fn);

      expect(await client.generation.providers()).toEqual(catalog);
      expect(await client.listChatProviders()).toEqual(catalog);
    });
  });

  // =========================================================================
  // Transition control plane
  // =========================================================================
  describe('Transition control plane', () => {
    it('proposes a Transition through the project-scoped endpoint', async () => {
      const data = { transition_id: TRANSITION_ID, reused: false, view: transitionView() };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        kind: 'structured_yops' as const,
        request_id: 'request:proposal:1',
        workspace_id: 'ws_1',
        operations: [{ set: { path: 'device/name', value: 'greenhouse' } }],
        why: 'Rename the device.',
      };

      expect(await client.proposeTransition('proj_1', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('proposes from a server-owned Workspace extraction candidate', async () => {
      const data = {
        transition_id: SECOND_TRANSITION_ID,
        reused: false,
        view: transitionView({ transition_id: SECOND_TRANSITION_ID }),
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        kind: 'structured_yops' as const,
        request_id: 'request:proposal:extract',
        workspace_id: 'ws_1',
        extraction_candidate_id: 'candidate:abc',
        if_revision: 4,
      };

      expect(await client.proposeTransition('proj_1', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('proposes an exact-source import through the same project-scoped endpoint', async () => {
      const data = {
        transition_id: TRANSITION_ID,
        reused: false,
        view: transitionView({ request_kind: 'exact_source_import' }),
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        kind: 'exact_source_import' as const,
        request_id: 'request:proposal:import',
        workspace_id: 'ws_1',
        artifact: SOURCE_ARTIFACT,
        root: SOURCE_ROOT,
        why: 'Import source verbatim.',
      };

      expect(await client.proposeTransition('proj_1', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('proposes an exact-source edit as replace-scalar operations', async () => {
      const data = {
        transition_id: TRANSITION_ID,
        reused: false,
        view: transitionView({ request_kind: 'exact_source_edit' }),
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        kind: 'exact_source_edit' as const,
        request_id: 'request:proposal:edit',
        workspace_id: 'ws_1',
        artifact: SOURCE_ARTIFACT,
        operations: [
          {
            op: 'replace_scalar' as const,
            path: ['frontmatter', 'title'],
            expect: 'Draft title',
            value: 'Reviewed title',
          },
        ],
      };

      expect(await client.proposeTransition('proj_1', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('proposes an exact-source revert from a CommitV2 id', async () => {
      const data = {
        transition_id: TRANSITION_ID,
        reused: false,
        view: transitionView({ request_kind: 'exact_source_revert' }),
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        kind: 'exact_source_revert' as const,
        request_id: 'request:proposal:revert',
        workspace_id: 'ws_1',
        commit_id: digest('7'),
      };

      expect(await client.proposeTransition('proj_1', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('inspects one project-scoped Transition', async () => {
      const data = { transition_id: TRANSITION_ID, view: transitionView() };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      expect(await client.inspectTransition('proj_1', 'trn_abc')).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions/trn_abc'),
        expect.objectContaining({ method: 'GET', body: undefined })
      );
    });

    it('rejects malformed Transition runtime responses', async () => {
      const fn = mockFetch(successResponse({ transition_id: TRANSITION_ID, view: {} }));
      const client = createTestClient(fn);

      await expect(client.inspectTransition('proj_1', 'trn_abc')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        status: 200,
      });
    });

    it('rejects a Transition control-plane response without a TransitionViewV1 projection', async () => {
      const fn = mockFetch(
        successResponse({
          transition_id: TRANSITION_ID,
          view: transitionView({ transition: null }),
        })
      );
      const client = createTestClient(fn);

      await expect(client.inspectTransition('proj_1', 'trn_abc')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        status: 200,
      });
    });

    it('verifies one Transition with an explicit idempotency key', async () => {
      const data = {
        transition_id: TRANSITION_ID,
        reused: false,
        view: transitionView(),
        statements: [],
        operational_results: [],
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);

      expect(
        await client.verifyTransition('proj_1', 'trn_abc', { request_id: 'request:verify:1' })
      ).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions/trn_abc/verify'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ request_id: 'request:verify:1' }),
        })
      );
    });

    it('attaches only an external predicate payload and subject roles', async () => {
      const data = { transition_id: TRANSITION_ID, reused: false, view: transitionView() };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        request_id: 'request:statement:1',
        predicate_type: 'example.dev/review/v1',
        predicate: { outcome: 'reviewed' },
        subjects: ['proposal' as const],
      };

      expect(await client.attachTransitionStatement('proj_1', 'trn_abc', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions/trn_abc/statements'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('creates a Decision from an immutable review precondition', async () => {
      const data = {
        transition_id: TRANSITION_ID,
        reused: false,
        decision_digest: digest('5'),
        review_digest: digest('6'),
        decision: { schema: 't3x/statement/v1' },
        view: transitionView(),
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        request_id: 'request:decision:1',
        outcome: 'accepted' as const,
        precondition: {
          workspace_revision: 4,
          ref_name: 'main',
          ref_head: null,
          effect_digest: digest('1'),
          proposal_digest: digest('2'),
          statement_digests: [digest('3')],
          policy_digest: digest('4'),
          review_digest: digest('6'),
        },
      };

      expect(await client.decideTransition('proj_1', 'trn_abc', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions/trn_abc/decisions'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('creates a Commit only from a recorded Decision and expected head', async () => {
      const data = {
        transition_id: TRANSITION_ID,
        reused: false,
        commit_digest: digest('6'),
        commit: { schema: 't3x/commit/v2' },
        transition: transitionGraphView(),
      };
      const fn = mockFetch(successResponse(data));
      const client = createTestClient(fn);
      const input = {
        request_id: 'request:commit:1',
        decision_digest: digest('5'),
        expected_head: null,
      };

      expect(await client.commitTransition('proj_1', 'trn_abc', input)).toEqual(data);
      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining('/v1/projects/proj_1/transitions/trn_abc/commits'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(input) })
      );
    });

    it('encodes project and Transition ids in control-plane paths', async () => {
      const fn = mockFetch(
        successResponse({ transition_id: TRANSITION_ID, view: transitionView() })
      );
      const client = createTestClient(fn);

      await client.inspectTransition('project/with space', 'transition/with space');

      expect(fn).toHaveBeenCalledWith(
        expect.stringContaining(
          '/v1/projects/project%2Fwith%20space/transitions/transition%2Fwith%20space'
        ),
        expect.objectContaining({ method: 'GET' })
      );
    });

    it('passes AbortSignal through Transition inspection', async () => {
      const fn = mockFetch(
        successResponse({ transition_id: TRANSITION_ID, view: transitionView() })
      );
      const client = createTestClient(fn);
      const controller = new AbortController();

      await client.inspectTransition('proj_1', 'trn_abc', { signal: controller.signal });

      expect(fn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ signal: controller.signal })
      );
    });
  });

  describe('YSchema Composition Registry', () => {
    const composition = {
      apiVersion: 't3x.dev/yschema-composition/v1' as const,
      id: 'composition:prd',
      revision: 2,
      family: 'prd' as const,
      status: 'draft' as const,
      core: { canonicalName: 't3x/prd-core', version: '1.1.0' },
      modules: [
        {
          canonicalName: 't3x/prd-frontend-design',
          version: '1.0.0',
          order: 10,
        },
      ],
    };

    it('lists the project-visible Registry with encoded filters', async () => {
      const fn = mockFetch(successResponse({ items: [], next_cursor: null, has_more: false }));
      const client = createTestClient(fn);

      await client.listYSchemaArtifacts({
        projectId: 'project/a',
        family: 'prd',
        kind: 'module',
        limit: 12,
      });

      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/projects/project%2Fa/yschema/artifacts');
      expect(url).toContain('family=prd');
      expect(url).toContain('kind=module');
      expect(url).toContain('limit=12');
    });

    it('previews and applies an exact saved Composition revision', async () => {
      const fn = mockFetch(successResponse({ composition, workspaceRevision: 8 }));
      const client = createTestClient(fn);

      await client.previewYSchemaComposition(composition, 'proj_1');
      await client.applyWorkspaceYSchemaComposition('proj_1', 'workspace/1', {
        workspaceRevision: 7,
        compositionRevision: 2,
        compositionHash: 'sha256:composition',
      });

      expect(fn).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('/v1/projects/proj_1/yschema/compositions/preview'),
        expect.objectContaining({ method: 'POST', body: JSON.stringify(composition) })
      );
      expect(fn).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining(
          '/v1/projects/proj_1/workspaces/workspace%2F1/schema-composition/apply'
        ),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            if_revision: 7,
            composition_revision: 2,
            composition_hash: 'sha256:composition',
          }),
        })
      );
    });

    it('lists and publishes immutable project Schema versions', async () => {
      const fn = mockFetch(successResponse({ items: [] }));
      const client = createTestClient(fn);

      await client.listProjectYSchemaVersions('project/a', 'prd');
      await client.publishWorkspaceYSchemaComposition('project/a', 'workspace/1', {
        compositionRevision: 2,
        compositionHash: 'sha256:composition',
        canonicalName: 'projects/project-a/prd',
        version: '1.0.0',
        title: 'Project A PRD',
        releaseNotes: 'Initial composed contract.',
      });

      expect(fn).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('/v1/projects/project%2Fa/yschema/versions?family=prd'),
        expect.objectContaining({ method: 'GET' })
      );
      expect(fn).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining(
          '/v1/projects/project%2Fa/workspaces/workspace%2F1/schema-composition/publish'
        ),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            visibility: 'community',
            composition_revision: 2,
            composition_hash: 'sha256:composition',
            canonical_name: 'projects/project-a/prd',
            version: '1.0.0',
            title: 'Project A PRD',
            release_notes: 'Initial composed contract.',
          }),
        })
      );
    });
  });

  // =========================================================================
  // createClient helper
  // =========================================================================
  describe('createClient', () => {
    it('returns T3xClient instance', () => {
      const client = createClient({ baseUrl: 'http://localhost:8000' });
      expect(client).toBeInstanceOf(T3xClient);
    });
  });

  // =========================================================================
  // Query parameter handling
  // =========================================================================
  describe('query parameters', () => {
    it('skips undefined values in query params', async () => {
      const fn = mockFetch(successResponse({ commits: [], limit: 20, offset: 0 }));
      const client = createTestClient(fn);

      await client.listCommits('proj_1', { limit: 10 });
      const url = (fn.mock.calls[0] as unknown[])[0] as string;
      expect(url).toContain('/v1/projects/proj_1/commits');
      expect(url).toContain('limit=10');
      expect(url).not.toContain('offset');
    });
  });
});

describe('exact State export', () => {
  it('sends an exact commit, format and optional State expectation', async () => {
    const artifact = {
      format: 'json',
      scope: 'full-state-value',
      mimeType: 'application/json',
      filename: 'state.json',
      content: '{}\n',
      byteLength: 3,
      byteDigest: digest('a'),
      sourceCommit: descriptor('commit', 'b'),
      sourceState: descriptor('state', 'c'),
      codec: { mediaType: 'application/json', version: '1' },
      serialization: 't3x.json-value/v1',
    };
    const fetchFn = mockFetch(successResponse(artifact));
    const client = createTestClient(fetchFn);
    await expect(
      client.exportCommitState('project', digest('b'), 'json', digest('c'))
    ).resolves.toEqual(artifact);
    const url = new URL(vi.mocked(fetchFn).mock.calls[0][0] as string);
    expect(decodeURIComponent(url.pathname)).toBe(`/v1/commits/${digest('b')}/export`);
    expect(url.searchParams.get('project_id')).toBe('project');
    expect(url.searchParams.get('state_digest')).toBe(digest('c'));
  });
  it('rejects a legacy Leaf-shaped successful response', async () => {
    const client = createTestClient(mockFetch(successResponse({ output: 'generated content' })));
    await expect(client.exportCommitState('project', digest('b'), 'yaml')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

it('validates the delivery receipt response and sends the explicit idempotent request', async () => {
  const request = {
    targetId: 't3x:committed-state',
    commitDigest: digest('a'),
    format: 'yaml' as const,
    workspaceRevision: 1,
    idempotencyKey: 'a1234567-1234-4123-8123-123456789012',
  };
  const receipt = {
    ...request,
    id: 'b1234567-1234-4123-8123-123456789012',
    projectId: 'p',
    workspaceId: 'w',
    adapter: 't3x.download/v1',
    artifactDigest: null,
    status: 'failed',
    errorCode: 'ARTIFACT_PREPARATION_FAILED',
    requestDigest: 'c'.repeat(64),
    retryOf: null,
    attempt: 1,
    createdAt: new Date().toISOString(),
  };
  const fetchFn = mockFetch(successResponse({ receipt, artifact: null }));
  const client = createTestClient(fetchFn);
  expect((await client.prepareWorkspaceDelivery('p', 'w', request)).receipt.status).toBe('failed');
  expect(fetchFn).toHaveBeenCalledWith(
    expect.stringContaining('/projects/p/workspaces/w/deliveries'),
    expect.objectContaining({ method: 'POST', body: JSON.stringify(request) })
  );
  const badClient = createTestClient(
    mockFetch(successResponse({ receipt: { ...receipt, status: 'deployed' }, artifact: null }))
  );
  await expect(badClient.prepareWorkspaceDelivery('p', 'w', request)).rejects.toThrow();
});

it('accepts a prepared portable artifact delivery', async () => {
  const request = {
    targetId: 't3x:portable-artifact',
    commitDigest: digest('a'),
    format: 'bundle' as const,
    workspaceRevision: 1,
    idempotencyKey: 'a1234567-1234-4123-8123-123456789012',
  };
  const content = '{}\n';
  const artifact = {
    format: 'bundle',
    scope: 'portable-commit',
    mimeType: 'application/json',
    filename: 'artifact.t3x.json',
    content,
    byteLength: 3,
    byteDigest: digest('b'),
    sourceCommit: descriptor('commit', 'a'),
    sourceState: descriptor('state', 'c'),
    schemaDigest: digest('d'),
    serialization: 't3x.portable-artifact/v1',
  };
  const receipt = {
    ...request,
    id: 'b1234567-1234-4123-8123-123456789012',
    projectId: 'p',
    workspaceId: 'w',
    adapter: 't3x.portable/v1',
    artifactDigest: artifact.byteDigest,
    status: 'prepared',
    errorCode: null,
    requestDigest: 'c'.repeat(64),
    retryOf: null,
    attempt: 1,
    createdAt: new Date().toISOString(),
  };
  const client = createTestClient(mockFetch(successResponse({ receipt, artifact })));
  const result = await client.prepareWorkspaceDelivery('p', 'w', request);
  expect(result.receipt).toMatchObject({
    adapter: 't3x.portable/v1',
    format: 'bundle',
    status: 'prepared',
    artifactDigest: artifact.byteDigest,
  });
  expect(result.artifact).toEqual(artifact);
});

it('publishes and reads exact author content using the presentation runtime contract', async () => {
  const result = {
    commitDigest: digest('a'),
    stateDigest: digest('b'),
    presentation: null,
    createdBy: null,
    createdAt: null,
  };
  const fetchFn = mockFetch(successResponse(result));
  const client = createTestClient(fetchFn);
  await client.getStatePresentation('p', digest('a'), digest('c'));
  expect(fetchFn).toHaveBeenCalledWith(
    expect.stringContaining(
      `/v1/projects/p/commits/${encodeURIComponent(digest('a'))}/presentation?presentation_digest=${encodeURIComponent(digest('c'))}`
    ),
    expect.objectContaining({ method: 'GET' })
  );
  await client.publishStatePresentation('p', digest('a'), { description: 'Authored' });
  expect(fetchFn).toHaveBeenLastCalledWith(
    expect.stringContaining('/presentation'),
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ description: 'Authored' }) })
  );
  const bad = createTestClient(
    mockFetch(successResponse({ ...result, presentation: { digest: 'invalid', document: {} } }))
  );
  await expect(bad.getStatePresentation('p', digest('a'))).rejects.toThrow();
});

it('reads a pinned generic Overview and rejects incompatible status claims', async () => {
  const result = {
    revision: { commitDigest: digest('a'), stateDigest: digest('b'), presentationDigest: null },
    author: null,
    summary: { kind: 'sections', rootType: 'null', total: 0, truncated: false, items: [] },
    render: {
      context: {
        sourceCommit: descriptor('commit', 'a'),
        sourceState: descriptor('state', 'b'),
        value: null,
        binding: null,
        validation: 'not-run',
      },
      status: {
        state: 'loaded',
        schema: 'not-requested',
        renderer: 'fallback',
        validation: 'not-run',
      },
      renderer: { key: 't3x.generic', version: 1, modelSchema: 't3x.render/generic-state/v1' },
      model: { value: null },
      recovery: { json: 'null', yaml: 'null' },
    },
  };
  const fetchFn = mockFetch(successResponse(result));
  const client = createTestClient(fetchFn);
  expect(
    await client.getStateOverview('team/project', digest('a'), {
      stateDigest: digest('b'),
      presentationDigest: digest('c'),
    })
  ).toEqual(result);
  const url = new URL(vi.mocked(fetchFn).mock.calls[0]![0] as string);
  expect(url.pathname).toContain('/projects/team%2Fproject/');
  expect(url.searchParams.get('state_digest')).toBe(digest('b'));
  expect(url.searchParams.get('presentation_digest')).toBe(digest('c'));
  const bad = createTestClient(
    mockFetch(
      successResponse({
        ...result,
        render: { ...result.render, status: { ...result.render.status, validation: 'passed' } },
      })
    )
  );
  await expect(bad.getStateOverview('p', digest('a'))).rejects.toThrow();
});

describe('Workspace authoring client', () => {
  it('encodes resource identity, selection and cursor without turning reads into writes', async () => {
    const fetchFn = mockFetch(successResponse({ compositionRevision: 20 }));
    const client = createTestClient(fetchFn);
    await client.workspaces.authoring.read('project/a', 'ws b', {
      action_id: 'mcp:2',
      node_id: 'node:x',
      before_sequence: 8,
      limit: 5,
    });
    const [url, options] = vi.mocked(fetchFn).mock.calls[0];
    expect(String(url)).toContain('/v1/projects/project%2Fa/workspaces/ws%20b/authoring?');
    expect(new URL(String(url)).searchParams.get('action_id')).toBe('mcp:2');
    expect(new URL(String(url)).searchParams.get('before_sequence')).toBe('8');
    expect(options?.method).toBe('GET');
  });
  it('keeps publication identity stable and handles stale saves as API conflicts', async () => {
    const fetchFn = mockFetch(errorResponse('DRAFT_CONFLICT', 'Draft changed'), 409, false);
    const client = createTestClient(fetchFn);
    const request = {
      request_id: 'op-1',
      expected_workspace_revision: 4,
      expected_revision: 2,
      expected_ref_head: null,
      operations: [{ set: { path: 'x', value: 3 } }],
    };
    await expect(client.workspaces.authoring.publish('p', 'w', request)).rejects.toThrow(
      'Draft changed'
    );
    expect(JSON.parse(String(vi.mocked(fetchFn).mock.calls[0][1]?.body))).toEqual(request);
    const saved = mockFetch(successResponse({ kind: 'published' }));
    await createTestClient(saved).workspaces.authoring.publishCandidate('p', 'w', 'trn_1', {
      request_id: 'publication-1',
    });
    expect(String(vi.mocked(saved).mock.calls[0][0])).toContain(
      '/authoring/candidates/trn_1/publication'
    );
  });
});
