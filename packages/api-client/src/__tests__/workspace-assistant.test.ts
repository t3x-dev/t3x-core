import { describe, expect, it } from 'vitest';
import { WorkspaceAssistantEventSchema, WorkspaceRichMessageSchema } from '../workspace-assistant';

describe('Workspace assistant events', () => {
  it('preserves text when a newer interaction cannot be read', () => {
    const event = WorkspaceAssistantEventSchema.parse({
      type: 'done',
      turnHash: 't',
      content: 'See the summary.',
      richMessage: { version: 2, block: { kind: 'new' } },
    });
    expect(event.content).toBe('See the summary.');
    expect(WorkspaceRichMessageSchema.safeParse(event.richMessage).success).toBe(false);
  });
  it.each([
    { type: 'operation', name: 'requestProposal', status: 'completed' },
    { type: 'operation', name: 'requestProposal', operationId: 'op', status: 'bogus' },
    { type: 'text', content: [] },
    { type: 'proposal_ready', transitionId: '' },
    { type: 'done', turnHash: 42, content: 'hi' },
    { type: 'done', turnHash: '   ', content: 'hi' },
  ])('rejects broken transport fields on $type', (event) => {
    expect(WorkspaceAssistantEventSchema.safeParse(event).success).toBe(false);
  });
  it('keeps capability-specific fields for comparison with stored history', () => {
    const event = {
      type: 'operation',
      operationId: 'op',
      name: 'requestProposal',
      status: 'completed',
      result: { kind: 'content', status: 'candidate', warnings: ['Check this.'] },
      block: { kind: 'proposal' },
    };
    expect(WorkspaceAssistantEventSchema.parse(event)).toEqual(event);
  });
});
