import {
  type TransitionActorRef as ActorRef,
  inspectTransition as inspectTransitionQuery,
  type TransitionInspectionPorts,
  type TransitionInspectionView,
} from '@t3x-dev/application';
import {
  type AnyDB,
  getTransitionPolicyBinding,
  resolveTransitionProposalGraph,
} from '@t3x-dev/storage';
import type { DecisionStatement } from '@t3x-dev/transition';
import {
  type ProposalGenerationReviewProjection,
  projectProposalGenerationReview,
} from '../proposal-generation-projection';
import { delegatedRefPolicy } from '../repository-agent-delegation';
import { refPolicyForActor, resolveApplicableTransitionPolicy } from './applicable-policy';

export type TransitionControlPlaneView =
  TransitionInspectionView<ProposalGenerationReviewProjection>;

export async function inspectTransition(input: {
  db: AnyDB;
  projectId: string;
  transitionId: string;
  actor?: ActorRef;
  decision?: DecisionStatement;
}): Promise<TransitionControlPlaneView> {
  const ports: TransitionInspectionPorts<ProposalGenerationReviewProjection> = {
    resolveTransitionProposalGraph: ({ projectId, transitionId }) =>
      resolveTransitionProposalGraph(input.db, projectId, transitionId),
    getTransitionPolicyBinding: async ({ projectId, refName }) =>
      refPolicyForActor(
        await delegatedRefPolicy(
          input.db,
          projectId,
          refName,
          input.actor,
          await getTransitionPolicyBinding(input.db, projectId, refName)
        ),
        input.actor
      ),
    resolveApplicableTransitionPolicy: ({ refPolicyBinding, requestKind, preparationFacts }) =>
      resolveApplicableTransitionPolicy({
        refPolicyBinding,
        requestKind,
        preparationFacts,
      }),
    projectProposalGenerationReview,
  };

  return inspectTransitionQuery(
    {
      projectId: input.projectId,
      transitionId: input.transitionId,
      actor: input.actor,
      decision: input.decision,
    },
    ports
  );
}
