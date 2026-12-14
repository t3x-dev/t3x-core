/**
 * Context Builder Tests
 *
 * Tests for building LLM context from commits and pins.
 */

import { describe, expect, it } from 'vitest';
import {
  buildConversationContext,
  buildMemoryFromPins,
  type ConversationData,
  estimateTokens,
  filterActivePins,
} from '../../context/builder';
import type { SemanticContent } from '../../semantic/types';
import type { ConversationContext, Material, Pin } from '../../types';

// ═══════════════════════════════════════════════════════════════════════════
// Test Fixtures
// ═══════════════════════════════════════════════════════════════════════════

const mockKnowledge: SemanticContent = {
  trees: [
    { key: 'travel_plan', slots: { destination: 'Tokyo', season: 'spring' }, children: [] },
    { key: 'budget', slots: { amount: 3000, per: 'person' }, children: [] },
  ],
  relations: [{ from: 'budget', to: 'travel_plan', type: 'causes' as const }],
};

const mockConversation: ConversationData = {
  id: 'conv_1',
  title: 'Trip Planning Discussion',
  turns: [
    { role: 'user', content: 'I want to plan a trip to Japan.' },
    { role: 'assistant', content: 'Great choice! When would you like to go?' },
  ],
};

const mockPins: Pin[] = [
  {
    id: 'pin_1',
    project_id: 'proj_test',
    type: 'conversation',
    ref_id: 'conv_1',
    pinned_at: '2025-01-10T00:00:00Z',
  },
  {
    id: 'pin_2',
    project_id: 'proj_test',
    type: 'leaf',
    ref_id: 'leaf_1',
    pinned_at: '2025-01-10T00:00:00Z',
  },
];

// ═══════════════════════════════════════════════════════════════════════════
// estimateTokens Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('estimateTokens', () => {
  it('estimates tokens based on character count', () => {
    // ~4 characters per token
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTokens('a'.repeat(100))).toBe(25);
  });

  it('handles empty string', () => {
    expect(estimateTokens('')).toBe(0);
  });

  it('rounds up partial tokens', () => {
    expect(estimateTokens('abc')).toBe(1); // 3/4 = 0.75, ceil = 1
    expect(estimateTokens('abcde')).toBe(2); // 5/4 = 1.25, ceil = 2
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// filterActivePins Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('filterActivePins', () => {
  it('returns no pins when config is null', () => {
    const result = filterActivePins(mockPins, null);
    expect(result).toHaveLength(0);
  });

  it('returns no pins when config is undefined', () => {
    const result = filterActivePins(mockPins, undefined);
    expect(result).toHaveLength(0);
  });

  it('returns all pins when selected_pin_ids is null', () => {
    const config: ConversationContext = {
      conversation_id: 'conv_test',
      selected_pin_ids: null,
      updated_at: '2025-01-10T00:00:00Z',
    };
    const result = filterActivePins(mockPins, config);
    expect(result).toHaveLength(2);
  });

  it('returns empty array when selected_pin_ids is empty', () => {
    const config: ConversationContext = {
      conversation_id: 'conv_test',
      selected_pin_ids: [],
      updated_at: '2025-01-10T00:00:00Z',
    };
    const result = filterActivePins(mockPins, config);
    expect(result).toHaveLength(0);
  });

  it('returns only selected pins', () => {
    const config: ConversationContext = {
      conversation_id: 'conv_test',
      selected_pin_ids: ['pin_1'],
      updated_at: '2025-01-10T00:00:00Z',
    };
    const result = filterActivePins(mockPins, config);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('pin_1');
  });

  it('handles non-existent pin IDs gracefully', () => {
    const config: ConversationContext = {
      conversation_id: 'conv_test',
      selected_pin_ids: ['pin_nonexistent'],
      updated_at: '2025-01-10T00:00:00Z',
    };
    const result = filterActivePins(mockPins, config);
    expect(result).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// buildConversationContext Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('buildConversationContext', () => {
  it('builds context with only commit when no pins', () => {
    const result = buildConversationContext({
      knowledge: mockKnowledge,
      projectPins: [],
      conversations: new Map(),
    });

    expect(result.text).toContain('## Current Knowledge');
    expect(result.text).toContain('travel_plan:');
    expect(result.text).toContain('destination: Tokyo');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].type).toBe('commit');
    expect(result.token_estimate).toBeGreaterThan(0);
  });

  it('builds context with commit and pinned conversation', () => {
    const conversations = new Map<string, ConversationData>();
    conversations.set('conv_1', mockConversation);

    const result = buildConversationContext({
      knowledge: mockKnowledge,
      projectPins: [mockPins[0]], // Only conversation pin
      contextConfig: {
        conversation_id: 'conv_test',
        selected_pin_ids: null,
        updated_at: '2025-01-10T00:00:00Z',
      },
      conversations,
    });

    expect(result.text).toContain('## Current Knowledge');
    expect(result.text).toContain('## Recent Discussions');
    expect(result.text).toContain('Trip Planning Discussion');
    expect(result.text).toContain('I want to plan a trip to Japan.');
    expect(result.sources).toHaveLength(2);
    expect(result.sources[1].type).toBe('conversation');
  });

  it('omits a historical Leaf pin even if selected', () => {
    const result = buildConversationContext({
      projectPins: [mockPins[1]],
      contextConfig: {
        conversation_id: 'conv_test',
        selected_pin_ids: [mockPins[1].id],
        updated_at: '2025-01-10T00:00:00Z',
      },
      conversations: new Map(),
    });

    expect(result.text).toBe('');
    expect(result.sources).toEqual([]);
  });

  it('respects context config filtering', () => {
    const conversations = new Map<string, ConversationData>();
    conversations.set('conv_1', mockConversation);

    const contextConfig: ConversationContext = {
      conversation_id: 'conv_test',
      selected_pin_ids: ['pin_1'], // Only conversation pin
      updated_at: '2025-01-10T00:00:00Z',
    };

    const result = buildConversationContext({
      knowledge: mockKnowledge,
      projectPins: mockPins,
      contextConfig,
      conversations,
    });

    expect(result.text).toContain('## Recent Discussions');
    expect(result.text).not.toContain('## Previous Outputs & Lessons');
    expect(result.sources).toHaveLength(2); // commit + 1 conversation
  });

  it('includes selected material text beyond the previous 4000 character cap', () => {
    const materialText = `${'A'.repeat(4500)}deep material marker`;
    const material: Material = {
      id: 'mat_long',
      project_id: 'proj_test',
      source_type: 'document',
      title: 'Long Notes',
      filename: 'long-notes.txt',
      mime_type: 'text/plain',
      content_text: materialText,
      content_hash: 'sha256:long-material',
      metadata: {},
      token_estimate: estimateTokens(materialText),
      created_at: '2025-01-10T00:00:00Z',
    };

    const result = buildConversationContext({
      knowledge: undefined,
      projectPins: [
        {
          id: 'pin_material',
          project_id: 'proj_test',
          type: 'import',
          ref_id: material.id,
          pinned_at: '2025-01-10T00:00:00Z',
        },
      ],
      contextConfig: {
        conversation_id: 'conv_test',
        selected_pin_ids: ['pin_material'],
        updated_at: '2025-01-10T00:00:00Z',
      },
      conversations: new Map(),
      materials: new Map([[material.id, material]]),
    });

    expect(result.text).toContain('deep material marker');
  });

  it('handles missing knowledge gracefully', () => {
    const result = buildConversationContext({
      knowledge: undefined,
      projectPins: [],
      conversations: new Map(),
    });

    expect(result.text).toBe('');
    expect(result.sources).toHaveLength(0);
    expect(result.token_estimate).toBe(0);
  });

  it('skips missing conversation data', () => {
    const result = buildConversationContext({
      knowledge: mockKnowledge,
      projectPins: [mockPins[0]], // Conversation pin
      contextConfig: {
        conversation_id: 'conv_test',
        selected_pin_ids: null,
        updated_at: '2025-01-10T00:00:00Z',
      },
      conversations: new Map(), // But no conversation data
    });

    expect(result.text).not.toContain('## Recent Discussions');
    expect(result.sources).toHaveLength(1); // Only commit
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// buildMemoryFromPins Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('buildMemoryFromPins', () => {
  it('builds context from pins only (no commit)', () => {
    const conversations = new Map<string, ConversationData>();
    conversations.set('conv_1', mockConversation);

    const result = buildMemoryFromPins({
      projectPins: [mockPins[0]],
      contextConfig: {
        conversation_id: 'conv_test',
        selected_pin_ids: null,
        updated_at: '2025-01-10T00:00:00Z',
      },
      conversations,
    });

    expect(result.text).not.toContain('## Current Knowledge');
    expect(result.text).toContain('## Recent Discussions');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].type).toBe('conversation');
  });

  it('returns empty context when no pins provided', () => {
    const result = buildMemoryFromPins({
      projectPins: [],
      conversations: new Map(),
    });

    expect(result.text).toBe('');
    expect(result.sources).toHaveLength(0);
  });
});
