/**
 * Tests for Leaf Constraint Validation
 *
 * @see packages/core/src/leaf/validate-constraints.ts
 */

import { describe, expect, it } from 'vitest';

import { generateAssertionId } from '../../leaf/validate-constraints';

// ═══════════════════════════════════════════════════════════════════════════
// generateAssertionId Tests
// ═══════════════════════════════════════════════════════════════════════════

describe('generateAssertionId', () => {
  it('generates ID with ast_ prefix', () => {
    const id = generateAssertionId();
    expect(id).toMatch(/^ast_/);
  });

  it('generates unique IDs', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      ids.add(generateAssertionId());
    }
    expect(ids.size).toBe(100);
  });

  it('generates ID with correct length (ast_ + 12 chars)', () => {
    const id = generateAssertionId();
    expect(id.length).toBe(4 + 12); // "ast_" (4) + nanoid(12)
  });
});
