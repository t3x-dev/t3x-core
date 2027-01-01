import {
  createDraftActionLedger,
  currentComposition,
  publishDraftAction,
} from '@t3x-dev/application';
import { createYOpsState, describeTransitionObject } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import {
  renderAssistantContext,
  turnAttachmentMaterialIds,
} from '../lib/workspace-assistant/context';
import type { PreparedAssistantContext } from '../lib/workspace-assistant/contracts';
import { assistantProviderCapabilities } from '../lib/workspace-assistant/policy';
import { authoringManifestDigest } from '../lib/workspace-authoring-generation';

function fixture(): Omit<PreparedAssistantContext, 'prompt' | 'disclosure'> {
  let ledger = createDraftActionLedger({
    allocation: 10,
    approval: false,
    channel: '#ops',
    replicas: 2,
    timeout: 30,
    regions: ['AU'],
  });
  const ops = [
    [{ set: { path: 'allocation', value: 20 } }, { set: { path: 'regions', value: ['AU', 'NZ'] } }],
    [
      { set: { path: 'allocation', value: 30 } },
      { set: { path: 'channel', value: '#pilot' } },
      { set: { path: 'replicas', value: 4 } },
      { set: { path: 'timeout', value: 45 } },
    ],
    [{ set: { path: 'allocation', value: 25 } }, { set: { path: 'approval', value: true } }],
  ];
  for (const [i, operations] of ops.entries()) {
    const result = publishDraftAction(ledger, {
      actionId: `A${i + 1}`,
      channel: i === 0 ? 'assistant' : i === 1 ? 'mcp' : 'manual',
      actor: { kind: 'human', id: 'user:test' },
      expectedRevision: i,
      operations,
      publishedAt: `2026-09-01T00:00:0${i}.000Z`,
    });
    if (result.kind !== 'published') throw Error('Fixture failed');
    ledger = result.ledger;
  }
  const basis = {
    schema: 't3x.application/workspace-authoring-basis/v1' as const,
    refName: 'main',
    refHead: null,
    baseDigest: describeTransitionObject(createYOpsState(ledger.base)).digest,
    initialization: { requestId: 'init', facts: 'server-only' },
  };
  return {
    input: {
      projectId: 'p',
      workspaceId: 'w',
      selectedActionId: 'A2',
      selectedNodeId: 'node:allocation',
    },
    workspaceRevision: 4,
    compositionRevision: 3,
    basis,
    ledger,
    current: currentComposition(ledger),
    manifestDigest: authoringManifestDigest(ledger, basis),
    sources: [],
    images: [],
    turns: [{ hash: 'u', role: 'user', content: 'Explain this change' }],
    olderTurnsAvailable: false,
  };
}
describe('Assistant model context', () => {
  it.each([
    ['node:regions', 'A1', 'regions/[1]', { state: 'present', current: 'NZ' }],
    ['node:allocation', 'A2', 'timeout', { state: 'unavailable' }],
    ['node:allocation', 'missing', 'allocation', { state: 'unavailable' }],
    ['node:regions', 'A1', 'regions/[4]', { state: 'unavailable' }],
  ] as const)('resolves only a current selection owned by %s at %s and %s', (selectedNodeId, selectedActionId, selectedPath, expected) => {
    const prepared = fixture();
    Object.assign(prepared.input, { selectedNodeId, selectedActionId, selectedPath });
    const result = renderAssistantContext(prepared);
    const envelope = JSON.parse((result.prompt.messages[0].content as string).split('\n')[1]);
    expect(envelope.currentTarget).toEqual({
      nodeId: selectedNodeId,
      path: selectedPath,
      ...expected,
    });
    expect(envelope.current).toEqual(prepared.current);
    if (selectedActionId === 'missing')
      expect(envelope.inspectedAction).toEqual({ actionId: 'missing', state: 'unavailable' });
  });

  it('binds all actions while explaining historical and current values separately', () => {
    const prepared = fixture();
    const result = renderAssistantContext(prepared);
    const envelope = JSON.parse(
      (result.prompt.messages[0].content as string).split('\n').slice(1).join('\n')
    );
    expect(envelope.fullManifest.actionCount).toBe(3);
    expect(envelope.current.allocation).toBe(25);
    expect(envelope.inspectedAction.cards).toHaveLength(4);
    expect(
      envelope.inspectedAction.cards.find((card: { path: string }) => card.path === 'allocation')
    ).toMatchObject({ before: 20, after: 30 });
    expect(envelope.fullManifest.digest).toBe(prepared.manifestDigest);
    expect(JSON.stringify(result)).not.toContain('server-only');
  });
  it('shows an outline with exact paths when the Draft is too large to show', () => {
    const prepared = fixture();
    prepared.input = { projectId: 'p', workspaceId: 'w' };
    prepared.current = Object.fromEntries(
      Array.from({ length: 60 }, (_, n) => [`section-${n}`, { body: `Section ${n} `.repeat(150) }])
    );
    const { prompt, disclosure } = renderAssistantContext(prepared);
    const envelope = JSON.parse((prompt.messages[0].content as string).split('\n')[1]);
    expect(envelope.current).toBeUndefined();
    expect(envelope.currentSlices.complete).toBe(false);
    expect(envelope.currentSlices.entries).toHaveLength(60);
    expect(envelope.currentSlices.entries[59]).toMatchObject({ path: 'section-59/body' });
    expect(envelope.currentSlices.entries[59].begins).toContain('Section 59');
    expect(disclosure.characters).toBeLessThanOrEqual(48_000);
  });
  it('bounds long conversations and source text without mutating canonical history', () => {
    const prepared = fixture();
    prepared.input.maxContextChars = 8000;
    prepared.sources = [
      {
        materialId: 'doc',
        resource: {
          uri: 't3x://projects/p/materials/doc',
          mediaType: 'text/plain',
          digest: `sha256:${'a'.repeat(64)}`,
        },
        content: 'source '.repeat(5000),
      },
    ];
    prepared.turns = [
      ...Array.from({ length: 40 }, (_, i) => ({
        hash: `u${i}`,
        role: 'user' as const,
        content: 'older context '.repeat(100),
      })),
      { hash: 'latest', role: 'user', content: 'Only discuss; do not propose.' },
    ];
    const result = renderAssistantContext(prepared);
    expect(result.disclosure.partial).toBe(true);
    expect(result.disclosure.characters).toBeLessThanOrEqual(8000);
    expect(result.prompt.messages.at(-1)?.content).toBe('Only discuss; do not propose.');
    expect(prepared.ledger.actions).toHaveLength(3);
    expect(prepared.sources[0].content.length).toBe(35000);
  });
  it('keeps Workspace data in the first text message and appends images to their own turn', () => {
    const prepared = fixture();
    const image = (id: string): PreparedAssistantContext['images'][number] => ({
      materialId: id,
      resource: {
        uri: `t3x://projects/p/materials/${id}`,
        mediaType: 'image/png',
        digest: `sha256:${'b'.repeat(64)}`,
      },
      data: 'A'.repeat(200_000),
    });
    prepared.images = [image('img_new')];
    prepared.turns = [
      { hash: 'u1', role: 'user', content: 'Old screenshot', imageMaterialIds: ['img_old'] },
      { hash: 'a1', role: 'assistant', content: 'Seen.' },
      { hash: 'u2', role: 'user', content: 'What does this show?', imageMaterialIds: ['img_new'] },
    ];
    const result = renderAssistantContext(prepared);
    const [workspace, ...turns] = result.prompt.messages;
    expect(typeof workspace.content).toBe('string');
    expect(workspace.content).not.toContain('AAAA');
    expect(turns[0].content).toBe('Old screenshot');
    expect(turns.at(-1)?.content).toEqual([
      { type: 'text', text: 'What does this show?' },
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(200_000) },
      },
    ]);
    expect(result.disclosure.characters).toBeLessThan(48_000);
    expect(result.disclosure.omitted.some((entry) => entry.startsWith('image:img_old'))).toBe(true);
  });
  it('reads only same-project material attachments from turn content blocks', () => {
    expect(
      turnAttachmentMaterialIds('p', [
        { type: 'text', text: 'hi' },
        { type: 'image', url: 't3x://projects/p/materials/img_1' },
        {
          type: 'file',
          url: 't3x://projects/p/materials/doc_1',
          filename: 'a.pdf',
          mime_type: 'application/pdf',
        },
        { type: 'image', url: 't3x://projects/other/materials/img_2' },
        { type: 'image', url: 'https://example.com/a.png' },
      ])
    ).toEqual({ images: ['img_1'], documents: ['doc_1'] });
  });
  it('does not invent tool support from provider catalog metadata', () => {
    expect(
      assistantProviderCapabilities({
        generate: async () => ({ text: '', usage: { inputTokens: 0, outputTokens: 0 } }),
      })
    ).toEqual({ tools: false, structured: false, chat: true });
  });
});
