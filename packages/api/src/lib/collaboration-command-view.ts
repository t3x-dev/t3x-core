import { randomUUID } from 'node:crypto';
import type { CollaborationCommandKind } from '@t3x-dev/application';
import type { StoredCollaborationPrincipalDto } from '@t3x-dev/storage';

export function principalView(principal: StoredCollaborationPrincipalDto) {
  return principal.kind === 'human'
    ? {
        kind: 'human' as const,
        principal_id: principal.principal_id,
        display_name: null,
        email: null,
        avatar_url: null,
      }
    : {
        kind: principal.kind,
        principal_id: principal.principal_id,
        display_name: null,
      };
}

export function mutation(
  kind: CollaborationCommandKind,
  evaluatedAt: string,
  outcome: 'applied' | 'unchanged' = 'applied'
) {
  return {
    request_id: `req_${randomUUID()}`,
    kind,
    outcome,
    evaluated_at: evaluatedAt,
  };
}
