import { emptyProposalReview, type ProposalDraft } from './draft';

export function createHumanProposalDraft(
  input: { why?: string; intent?: string } = {}
): ProposalDraft {
  return {
    schema: 't3x/proposal-draft',
    version: 1,
    intent:
      input.intent === undefined
        ? { mode: 'unspecified' }
        : { mode: 'authored', value: input.intent, evidence: [] },
    rationale:
      input.why === undefined
        ? { mode: 'unspecified' }
        : { mode: 'authored', value: input.why, evidence: [] },
    review: emptyProposalReview(),
  };
}
