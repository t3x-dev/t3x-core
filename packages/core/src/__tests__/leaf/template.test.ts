/**
 * Tests for Template System
 *
 * @see packages/core/src/leaf/template.ts
 * @see packages/core/src/leaf/templates/defaults.ts
 */

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TEMPLATES,
  getAllDefaultTemplates,
  getDefaultTemplate,
} from '../../leaf/templates';
import { LEAF_TYPES } from '../../types';

// ═══════════════════════════════════════════════════════════════════════════
// getDefaultTemplate Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('getDefaultTemplate', () => {
  it('returns template for each leaf type', () => {
    for (const leafType of LEAF_TYPES) {
      const template = getDefaultTemplate(leafType);
      expect(template).toBeDefined();
      expect(template.type).toBe(leafType);
    }
  });

  it('returns tweet template with correct structure', () => {
    const template = getDefaultTemplate('tweet');

    expect(template.id).toBe('tweet_default');
    expect(template.type).toBe('tweet');
    expect(template.systemPrompt).toContain('280 characters');
    expect(template.userPrompt).toContain('{{formattedKnowledge}}');
  });

  it('returns article template with sections', () => {
    const template = getDefaultTemplate('article');

    expect(template.id).toBe('article_default');
    expect(template.systemPrompt).toContain('headings');
  });

  it('returns linkedin template with professional guidance', () => {
    const template = getDefaultTemplate('linkedin');

    expect(template.systemPrompt).toContain('LinkedIn');
    expect(template.userPrompt).toContain('LinkedIn post');
  });

  it('returns reddit template with community guidance', () => {
    const template = getDefaultTemplate('reddit');

    expect(template.systemPrompt).toContain('community discussion');
    expect(template.userPrompt).toContain('Reddit post');
  });

  it('returns threads template with concise guidance', () => {
    const template = getDefaultTemplate('threads');

    expect(template.systemPrompt).toContain('Threads');
    expect(template.userPrompt).toContain('Threads post');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// getAllDefaultTemplates Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('getAllDefaultTemplates', () => {
  it('returns all default templates', () => {
    const templates = getAllDefaultTemplates();

    expect(templates).toHaveLength(LEAF_TYPES.length);
  });

  it('returns templates with unique IDs', () => {
    const templates = getAllDefaultTemplates();
    const ids = templates.map((t) => t.id);
    const uniqueIds = new Set(ids);

    expect(uniqueIds.size).toBe(templates.length);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// DEFAULT_TEMPLATES Registry Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('DEFAULT_TEMPLATES', () => {
  it('has entry for each leaf type', () => {
    for (const leafType of LEAF_TYPES) {
      expect(DEFAULT_TEMPLATES[leafType]).toBeDefined();
    }
  });

  it('each template has required fields', () => {
    for (const [type, template] of Object.entries(DEFAULT_TEMPLATES)) {
      expect(template.id).toBeDefined();
      expect(template.type).toBe(type);
      expect(template.name).toBeDefined();
      expect(template.description).toBeDefined();
      expect(template.systemPrompt).toBeDefined();
      expect(template.userPrompt).toBeDefined();
      expect(template.variables).toBeDefined();
    }
  });
});
