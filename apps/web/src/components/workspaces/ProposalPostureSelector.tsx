import type { WorkspaceProposalPosture } from '@/types/workspaces';

export const PROPOSAL_POSTURE_OPTIONS: Array<{
  value: WorkspaceProposalPosture;
  label: string;
  shortLabel: string;
  policy: string;
  title: string;
  description: string;
}> = [
  {
    value: 'source_only',
    label: 'Source only — use directly supported content',
    shortLabel: 'Source only',
    policy: 'strict grounding',
    title: 'Only generate changes directly supported by sources',
    description: 'Missing evidence remains visible and is never silently completed.',
  },
  {
    value: 'guided',
    label: 'Guided — allow explicit, basis-backed inference',
    shortLabel: 'Guided',
    policy: 'guided inference',
    title: 'Allow supported inference and expose the reasoning chain',
    description: 'Every inference keeps its basis, assumptions, and review boundary visible.',
  },
  {
    value: 'recommend',
    label: 'Recommend — propose improvements for human review',
    shortLabel: 'Recommend',
    policy: 'recommend + challenge',
    title: 'Propose improvements while preserving a way to challenge them',
    description:
      'Recommendations stay separate from source facts and always require a human decision.',
  },
];

export function proposalPostureOption(posture: WorkspaceProposalPosture) {
  return PROPOSAL_POSTURE_OPTIONS.find((option) => option.value === posture)!;
}
