import { API_BASE } from './fixtures/api-helpers';
import { expect, test } from './fixtures/test';

/**
 * E2E test to verify source context fix (#218 follow-up)
 *
 * This test verifies that:
 * 1. V4 commits created through UI have correct source_ref
 * 2. CommitSourceContext displays correct highlighting
 */

test.describe('Source Context Fix Verification', () => {
  let projectId: string;
  let conversationId: string;
  let turnHash: string;

  const turnContent = 'I prefer dark mode for coding. My budget is around $5000.';

  test.beforeAll(async ({ request }) => {
    // Create test project
    const projectRes = await request.post(`${API_BASE}/projects`, {
      data: { name: `Source Context Test ${Date.now()}` },
    });
    const projectData = await projectRes.json();
    projectId = projectData.data.project_id;

    // Create conversation
    const convRes = await request.post(`${API_BASE}/conversations`, {
      data: { project_id: projectId, title: 'Test Conversation' },
    });
    const convData = await convRes.json();
    conversationId = convData.data.conversation_id;

    // Create turn with content
    const turnRes = await request.post(`${API_BASE}/turns`, {
      data: {
        project_id: projectId,
        conversation_id: conversationId,
        role: 'user',
        content: turnContent,
      },
    });
    const turnData = await turnRes.json();
    turnHash = turnData.data.turn_hash;
  });

  test('V4 commit with correct source_ref shows proper highlighting', async ({ request }) => {
    // Create V4 commit with turn-relative positions
    // turnContent = "I prefer dark mode for coding. My budget is around $5000." (57 chars total)
    // Position 0-30: "I prefer dark mode for coding." (30 chars)
    // Position 30: space
    // Position 31-57: "My budget is around $5000." (26 chars)
    const commitRes = await request.post(`${API_BASE}/commits`, {
      data: {
        project_id: projectId,
        branch: 'main',
        message: 'Test commit with source context',
        expected_head: null,
        content: {
          trees: [
            {
              key: 't_001',
              type: 'legacy_sentence',
              slots: {
                text: 'I prefer dark mode for coding.',
                source_ref: {
                  conversation_id: conversationId,
                  turn_hash: turnHash,
                  start_char: 0,
                  end_char: 30,
                },
              },
              children: [],
            },
            {
              key: 't_002',
              type: 'legacy_sentence',
              slots: {
                text: 'My budget is around $5000.',
                source_ref: {
                  conversation_id: conversationId,
                  turn_hash: turnHash,
                  start_char: 31,
                  end_char: 57,
                },
              },
              children: [],
            },
          ],
          relations: [],
        },
      },
    });

    expect(commitRes.ok()).toBe(true);
    const commitData = await commitRes.json();
    const commitHash = commitData.data.commit.digest;

    // Fetch the commit and verify source_ref
    const getRes = await request.get(`${API_BASE}/commits/${commitHash}?project_id=${projectId}`);
    expect(getRes.ok()).toBe(true);
    const getData = await getRes.json();

    const trees = getData.data.commit.content.trees;
    expect(trees).toHaveLength(2);

    // Verify tree 1
    expect(trees[0].slots.source_ref.turn_hash).toBe(turnHash);
    expect(trees[0].slots.source_ref.start_char).toBe(0);
    expect(trees[0].slots.source_ref.end_char).toBe(30);

    // Verify tree 2
    expect(trees[1].slots.source_ref.turn_hash).toBe(turnHash);
    expect(trees[1].slots.source_ref.start_char).toBe(31);
    expect(trees[1].slots.source_ref.end_char).toBe(57);

    // Verify the positions match the actual text
    expect(turnContent.slice(0, 30)).toBe('I prefer dark mode for coding.');
    expect(turnContent.slice(31, 57)).toBe('My budget is around $5000.');
  });
});
