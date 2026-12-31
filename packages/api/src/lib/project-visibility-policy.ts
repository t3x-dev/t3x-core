import {
  type AnyDB,
  type ChangeProjectVisibilityInput,
  type ChangeProjectVisibilityResult,
  changeProjectVisibility,
  type ProjectVisibility,
  type ProjectVisibilityActorKind,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getGuestPolicy } from './guest-policy';

/** Versioned seam implemented by hosted compositions that enforce plan capacity. */
export const PROJECT_VISIBILITY_POLICY_VERSION = 1 as const;

export interface ProjectVisibilityPolicyInput {
  contractVersion: typeof PROJECT_VISIBILITY_POLICY_VERSION;
  projectId: string;
  namespaceId: string;
  fromVisibility: ProjectVisibility;
  toVisibility: ProjectVisibility;
  actor: { kind: ProjectVisibilityActorKind; id: string };
  publicationConfirmed: boolean;
}

export type ProjectVisibilityMutation = () => Promise<ChangeProjectVisibilityResult | null>;

/**
 * Host-owned orchestration seam for capacity reservation and publication policy.
 *
 * Implementations must invoke `mutate` at most once. Hosted implementations can
 * reserve capacity before it, release on mutation failure, and retain uncertain
 * reservations for reconciliation. The OSS default has no commercial limits.
 */
export interface ProjectVisibilityPolicy {
  execute(
    input: ProjectVisibilityPolicyInput,
    mutate: ProjectVisibilityMutation
  ): Promise<ChangeProjectVisibilityResult | null>;
}

export class ProjectVisibilityPolicyDeniedError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: 403 | 409 | 429 = 403
  ) {
    super(message);
    this.name = 'ProjectVisibilityPolicyDeniedError';
  }
}

/** Self-hosted deployments retain unrestricted local policy while sharing the command contract. */
export const allowAllProjectVisibilityPolicy: ProjectVisibilityPolicy = Object.freeze({
  execute: (_input: ProjectVisibilityPolicyInput, mutate: ProjectVisibilityMutation) => mutate(),
});

/** Both initial publication and Settings use the same guarded, audited change. */
export function applyProjectVisibility(
  c: Context,
  db: AnyDB,
  input: ChangeProjectVisibilityInput & { expectedVisibility: ProjectVisibility },
  policy: ProjectVisibilityPolicy = c.get('projectVisibilityPolicy') ??
    allowAllProjectVisibilityPolicy
) {
  const mutate = () =>
    getGuestPolicy(c).execute(db, { namespaceId: input.namespaceId }, (guarded) =>
      changeProjectVisibility(guarded, input)
    );
  if (input.expectedVisibility === input.visibility) return mutate();
  return policy.execute(
    {
      contractVersion: PROJECT_VISIBILITY_POLICY_VERSION,
      projectId: input.projectId,
      namespaceId: input.namespaceId,
      fromVisibility: input.expectedVisibility,
      toVisibility: input.visibility,
      actor: input.actor,
      publicationConfirmed: input.publicationConfirmed,
    },
    mutate
  );
}
