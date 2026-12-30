/**
 * Drafts Storage Tests
 *
 * Tests all draft operations and verifies database effects.
 * Drafts track LLM-generated content with lifecycle states.
 */

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  findAgentDraftById,
  findAgentDraftsByProject,
  insertAgentDraft,
} from '../queries/agent-drafts';
import { insertConversation } from '../queries/conversations';
import { insertProject } from '../queries/projects';
import { agentDrafts as drafts } from '../schema';
import { createTestDB, testData } from './setup';

describe('Drafts Storage', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let testProjectId: string;
  let testConversationId: string;

  beforeAll(async () => {
    const setup = await createTestDB();
    db = setup.db;
    cleanup = setup.cleanup;

    // Create a test project and conversation
    const project = await insertProject(db, testData.project({ name: 'Draft Test Project' }));
    testProjectId = project.projectId;

    const conv = await insertConversation(
      db,
      testData.conversation(testProjectId, { title: 'Draft Test Chat' })
    );
    testConversationId = conv.conversationId;
  });

  afterAll(async () => {
    await cleanup();
  });

  describe('insertAgentDraft', () => {
    it('creates a draft with generated ID', async () => {
      const input = {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'summary',
        bridgePayload: { intent: 'summarize' },
        llmConfig: { model: 'claude-3' },
        text: 'This is a summary.',
      };

      const result = await insertAgentDraft(db, input);

      expect(result).toBeDefined();
      expect(result.draftId).toMatch(/^draft_[a-f0-9]+$/);
      expect(result.bridgeId).toBe('summary');
      expect(result.text).toBe('This is a summary.');
      expect(result.status).toBe('ephemeral');
      expect(result.createdAt).toBeInstanceOf(Date);
    });

    it('stores the draft in the database', async () => {
      const input = {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'qa',
        bridgePayload: {},
        llmConfig: {},
        text: 'Stored draft',
      };

      const result = await insertAgentDraft(db, input);

      // Verify database effect
      const rows = await db.select().from(drafts).where(eq(drafts.draftId, result.draftId));

      expect(rows).toHaveLength(1);
      expect(rows[0].text).toBe('Stored draft');
      expect(rows[0].projectId).toBe(testProjectId);
    });

    it('stores bridge payload as JSON', async () => {
      const payload = { intent: 'answer', context: ['fact1', 'fact2'] };

      const result = await insertAgentDraft(db, {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'qa',
        bridgePayload: payload,
        llmConfig: {},
        text: 'Answer text',
      });

      const stored = JSON.parse(result.bridgePayloadJson);
      expect(stored).toEqual(payload);
    });

    it('stores LLM config as JSON', async () => {
      const config = { model: 'claude-3-opus', temperature: 0.7 };

      const result = await insertAgentDraft(db, {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'test',
        bridgePayload: {},
        llmConfig: config,
        text: 'LLM output',
      });

      const stored = JSON.parse(result.llmConfigJson);
      expect(stored).toEqual(config);
    });

    it('stores mustHave when provided', async () => {
      const mustHave = [{ type: 'keyword', value: 'important' }];

      const result = await insertAgentDraft(db, {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'test',
        bridgePayload: {},
        llmConfig: {},
        text: 'Text with mustHave',
        mustHave,
      });

      expect(result.mustHaveJson).toBeDefined();
      const stored = JSON.parse(result.mustHaveJson!);
      expect(stored).toEqual(mustHave);
    });

    it('stores base commit hash when provided', async () => {
      const result = await insertAgentDraft(db, {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'test',
        bridgePayload: {},
        llmConfig: {},
        text: 'Draft with base',
        baseCommitHash: 'sha256:abc123',
      });

      expect(result.baseCommitHash).toBe('sha256:abc123');
    });
  });

  describe('findAgentDraftById', () => {
    it('returns the draft when it exists', async () => {
      const created = await insertAgentDraft(db, {
        projectId: testProjectId,
        conversationId: testConversationId,
        bridgeId: 'find-test',
        bridgePayload: {},
        llmConfig: {},
        text: 'Find me',
      });

      const found = await findAgentDraftById(db, created.draftId);

      expect(found).toBeDefined();
      expect(found!.draftId).toBe(created.draftId);
      expect(found!.text).toBe('Find me');
    });

    it('returns null when draft does not exist', async () => {
      const found = await findAgentDraftById(db, 'draft_nonexistent');

      expect(found).toBeNull();
    });
  });

  describe('findAgentDraftsByProject', () => {
    it('returns drafts for a project', async () => {
      const newProject = await insertProject(db, testData.project({ name: 'List Drafts Project' }));
      const conv = await insertConversation(db, testData.conversation(newProject.projectId));

      await insertAgentDraft(db, {
        projectId: newProject.projectId,
        conversationId: conv.conversationId,
        bridgeId: 'a',
        bridgePayload: {},
        llmConfig: {},
        text: 'Draft A',
      });
      await insertAgentDraft(db, {
        projectId: newProject.projectId,
        conversationId: conv.conversationId,
        bridgeId: 'b',
        bridgePayload: {},
        llmConfig: {},
        text: 'Draft B',
      });

      const results = await findAgentDraftsByProject(db, { projectId: newProject.projectId });

      expect(results).toHaveLength(2);
      expect(results.every((d) => d.projectId === newProject.projectId)).toBe(true);
    });

    it('respects limit option', async () => {
      const results = await findAgentDraftsByProject(db, { projectId: testProjectId, limit: 2 });

      expect(results.length).toBeLessThanOrEqual(2);
    });
  });
});
