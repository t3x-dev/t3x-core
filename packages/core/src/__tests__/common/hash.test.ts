/**
 * Hash Utilities Tests
 *
 * Tests for text canonicalization and SHA-256 hashing.
 * Verifies deterministic hash generation.
 */

import { describe, expect, it } from 'vitest';
import { sha256 } from '../../common';

describe('sha256', () => {
  it('hashes string correctly', () => {
    const hash = sha256('hello');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  it('hashes object via JSON canonicalization', () => {
    const obj1 = { a: 1, b: 2 };
    const obj2 = { b: 2, a: 1 };

    // Same object, different key order → same hash
    expect(sha256(obj1)).toBe(sha256(obj2));
  });

  it('produces different hashes for different objects', () => {
    const obj1 = { a: 1 };
    const obj2 = { a: 2 };

    expect(sha256(obj1)).not.toBe(sha256(obj2));
  });

  it('handles nested objects', () => {
    const nested = { outer: { inner: 'value' } };
    const hash = sha256(nested);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('handles arrays', () => {
    const arr = [1, 2, 3];
    const hash = sha256(arr);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('Hash Determinism', () => {
  it('same input always produces same hash (objects)', () => {
    const obj = {
      project_id: 'proj_123',
      content: 'Test content',
      metadata: { tags: ['a', 'b'] },
    };

    const hash1 = sha256(obj);
    const hash2 = sha256(obj);
    const hash3 = sha256(obj);

    expect(hash1).toBe(hash2);
    expect(hash2).toBe(hash3);
  });
});
