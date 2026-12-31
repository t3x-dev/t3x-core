import type { ApiKeyPrincipalKind, TransitionScope } from '@t3x-dev/core';
import * as z from 'zod';

// Written out, because importing Core's lists would load the whole engine on every page.
// A test keeps them equal to Core.
export const PRINCIPAL_KINDS = [
  'human',
  'agent',
  'service',
] as const satisfies readonly ApiKeyPrincipalKind[];
export const SCOPES = [
  'transition:propose',
  'transition:inspect',
  'transition:verify',
  'transition:statement:issue',
  'transition:decide:accept',
  'transition:decide:override',
  'transition:decide:reject',
  'transition:commit:create',
  'transition:ref:advance',
] as const satisfies readonly TransitionScope[];

export const CredentialContextSchema = z.object({
  actor_kind: z.enum(PRINCIPAL_KINDS),
  credential_kind: z.string().min(1),
  project_id: z.string().nullable(),
  namespace_id: z.string().nullable(),
  transition_scopes: z.array(z.enum(SCOPES)),
  /** A connected app that commits on its own branch in this project and opens pull requests. */
  commits_on_branches: z.boolean().optional(),
});

export type CredentialContext = z.infer<typeof CredentialContextSchema>;
