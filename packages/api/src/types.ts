import type { RequestPrincipal } from '@t3x-dev/application';
import type { ApiKey, Draft } from '@t3x-dev/core';
import type { ConsumeRateLimitResult, Project, WebSession } from '@t3x-dev/storage';
import type { GuestPolicy } from './lib/guest-policy';
import type { InferenceIngressChannel } from './lib/inference';
import type { ProjectLifecyclePolicy } from './lib/project-lifecycle-policy';
import type { ProjectVisibilityPolicy } from './lib/project-visibility-policy';
import type { RateLimitStore } from './middleware/rate-limit';

/**
 * Hono environment type extension.
 *
 * Variables set by middleware and accessible via `c.get(key)`:
 * - `apiKey`: Set by auth middleware after successful API key validation
 */
export type AppEnv = {
  Variables: {
    apiKey?: ApiKey;
    managedRepositoryDelegation?: true;
    /** Set when an app connection makes a request that names no project, such as listing them. */
    appConnection?: {
      id: string;
      userId: string;
      mode: 'read' | 'prepare' | 'commit';
      allProjects: boolean;
    };
    /** An app that its person connected to all projects. Only then it writes where they are a visitor. */
    throughAllProjects?: true;
    /** Active browser session set by auth middleware. */
    session?: WebSession;
    /** Server-derived identity shared by every authenticated ingress. */
    requestPrincipal?: RequestPrincipal;
    /** Authenticated user ID. Set by auth middleware (JWT or API Key path). Undefined when AUTH_DISABLED=true. */
    userId?: string;
    /** Trusted host classification for inference admission; never copied from request payloads. */
    inferenceIngressChannel?: InferenceIngressChannel;
    /** Shared counter backend selected by createApp. */
    rateLimitStore?: RateLimitStore;
    /** Host auth may consume this credential's L2 allowance while checking current authority. */
    principalRateLimit?: { keyId: string; result: ConsumeRateLimitResult };
    /** Host-owned policy around project admissions into a namespace. */
    projectLifecyclePolicy?: ProjectLifecyclePolicy;
    projectVisibilityPolicy?: ProjectVisibilityPolicy;
    guestPolicy?: GuestPolicy;
    repositoryReadAccess?: {
      projectId: string;
      canEdit?: boolean;
      canDelete?: boolean;
      canManageAgentAccess?: boolean;
      project?: Project;
    };
    pendingSchemaWorkspace?: Draft;
  };
};
