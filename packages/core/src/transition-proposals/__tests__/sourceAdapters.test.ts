import { describe, expect, it } from 'vitest';
import { createYOpsEffect, createYOpsState } from '../../transition-adapters';
import { compileProposalDraft } from '../compiler';
import { createHumanProposalDraft } from '../sourceAdapters';

function effect() {
  return createYOpsEffect({
    base: createYOpsState({ service: { replicas: 2 } }),
    operations: [{ set: { path: 'service/replicas', value: 4 } }],
  }).effect;
}

describe('Proposal source adapters', () => {
  it('represents direct human edits without an LLM or fabricated Claims', () => {
    const omitted = compileProposalDraft({
      draft: createHumanProposalDraft(),
      effect: effect(),
      actor: { kind: 'human', id: 'user:operator' },
    });
    const explained = compileProposalDraft({
      draft: createHumanProposalDraft({ why: 'Prepare for the planned launch' }),
      effect: effect(),
      actor: { kind: 'human', id: 'user:operator' },
    });

    expect(omitted.ok).toBe(true);
    expect(explained.ok).toBe(true);
    if (!omitted.ok || !explained.ok) return;
    expect(omitted.proposal.predicate).toEqual({
      intent: { mode: 'unspecified' },
      rationale: { mode: 'unspecified' },
    });
    expect(explained.proposal.predicate.rationale).toEqual({
      mode: 'authored',
      value: 'Prepare for the planned launch',
      evidence: [],
    });
  });
});
