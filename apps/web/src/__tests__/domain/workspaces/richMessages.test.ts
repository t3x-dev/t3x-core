import { describe, expect, it } from 'vitest';
import { chatFields, readReply } from '@/domain/workspaces/richMessages';

const scope = { projectId: 'project', workspaceId: 'workspace' };
const operation = {
  name: 'requestProposal',
  status: 'completed',
  type: 'operation',
  operationId: 'verify',
  result: { kind: 'content', status: 'candidate', transitionId: 'candidate' },
};
const block = { kind: 'proposal', operationId: 'verify', transitionId: 'candidate' };
const subject = {
  version: 1,
  ...scope,
  baseDigest: 'base',
  refHead: null,
  workspaceRevision: 1,
  compositionRevision: 0,
  contentEpoch: 'initial',
  block,
};
function read(value: unknown) {
  return readReply({ workspace_assistant: value }, scope);
}

describe('assistant history', () => {
  it('keeps legacy Markdown and extracts a reference only from a completed content operation', () => {
    expect(readReply(undefined, scope)).toEqual({});
    expect(read({ operations: [operation] })).toEqual({ block });
    expect(read({ operations: [{ ...operation, status: 'started' }] }).block).toBeUndefined();
    expect(
      read({ operations: [{ ...operation, result: { ...operation.result, kind: 'schema' } }] })
        .block
    ).toBeUndefined();
    expect(read({ operations: [operation, operation] }).unavailable).toBe(true);
  });

  it('requires a completed matching result for controls in the versioned format', () => {
    const older = { ...operation, status: undefined };
    expect(read({ operations: [older] })).toEqual({ block });
    for (const op of [
      older,
      { ...operation, result: { ...operation.result, kind: 'unknown' } },
      { ...operation, result: { ...operation.result, operationId: 'someone-else' } },
    ])
      expect(read({ richMessage: subject, operations: [op] })).toEqual({ unavailable: true });

    const question = { question: 'Choose a timeout', options: ['90'] };
    const failed = {
      ...operation,
      name: 'askClarification',
      result: { status: 'blocked', question },
    };
    expect(
      read({
        richMessage: { ...subject, block: { kind: 'input', question } },
        operations: [failed],
      })
    ).toEqual({ unavailable: true });
  });

  it('never reinterprets a bad envelope, foreign identity or inconsistent operation as a legacy action', () => {
    for (const richMessage of [
      null,
      { ...subject, version: 2 },
      { ...subject, projectId: 'other' },
      { ...subject, block: { ...block, operationId: 'not-this-operation' } },
      { ...subject, block: { ...block, activate: true } },
      { ...subject, block: { kind: 'receipt', actionId: 'fake' } },
    ]) {
      expect(read({ operations: [operation], richMessage })).toEqual({ unavailable: true });
    }
  });

  it('offers only unique picker addresses in a bounded hint, without exposing any field values', () => {
    const data = {
      items: [
        { key: 'dup', title: 'secret' },
        { key: 'dup', title: 'hidden' },
      ],
      ...Object.fromEntries(
        Array.from({ length: 70 }, (_, i) => ['name-' + i, 'long private value'])
      ),
    };
    const { fields, displayPaths } = chatFields(data);
    expect(fields.some((row) => row.path.includes('[key=dup]'))).toBe(false);
    expect(displayPaths).toHaveLength(40);
    expect(displayPaths.join('')).not.toMatch(/secret|hidden|private/);
    expect(fields.length).toBeGreaterThan(displayPaths.length);
  });
});
