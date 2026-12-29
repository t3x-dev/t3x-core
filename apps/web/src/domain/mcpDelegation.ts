export const delegationModes = {
  read: 'Read',
  prepare: 'Propose changes',
  commit: 'Write',
} as const;
export type DelegationMode = keyof typeof delegationModes;

export const delegationModeDetails: Record<DelegationMode, string> = {
  read: 'See content and history.',
  prepare: 'Prepare changes. A person approves each one.',
  commit: 'Save changes without asking, where the project rules allow it.',
};
export type DelegationDays = 1 | 7 | 30;

export const authorizationPage = '/settings/agent-access/authorize';
export const connectAgentPage = '/settings/agent-access';

export function isAgentEntry(pathname: string) {
  return pathname === authorizationPage || pathname === connectAgentPage;
}

/** Show only the project name, and add its owner when two projects share that name. */
export function projectLabel(name: string, all: readonly { name: string }[]) {
  const short = (value: string) => value.split('/').at(-1) ?? value;
  const same = all.filter((item) => short(item.name).toLowerCase() === short(name).toLowerCase());
  return same.length > 1 ? name : short(name);
}

/** Display suffix for matching two saved selections of the same repository and branch. */
export function selectionLabel(id: string) {
  return id.slice(-8);
}

export type AttemptStatus =
  | 'pending'
  | 'approved'
  | 'cancelled'
  | 'expired'
  | 'token_issued'
  | 'spent_without_token'
  | 'code_expired'
  | 'closed';

export interface DelegationConsent {
  status: AttemptStatus;
  previewVersion: string | null;
  account: { id: string; name: string };
  clientName: string;
  repositoryLocked: boolean;
  /** False when the app names its own project or branch. */
  severalAllowed: boolean;
  /** Set instead of `selected` for all projects or more than one. */
  several: { all: boolean; projects: { id: string; name: string }[]; detail: string } | null;
  repositories: { id: string; name: string }[];
  selected: {
    id: string;
    name: string;
    branch: string;
    outcome: 'eligible' | 'protected' | 'policy' | 'read_only' | 'unknown' | 'draft_only';
    detail: string;
    readinessDetail?: string;
  } | null;
  scope: DelegationMode;
  mode: DelegationMode;
  days: DelegationDays;
  branchOnly: boolean;
  priorGrant: { id: string; clientName: string; wider: boolean } | null;
  preselections: { id: string; projectId: string; repository: string; branch: string }[];
}

export interface ConnectionChoices {
  resourceUrl?: string;
  clients: { id: string; name: string; cimd?: boolean; nativeLoopback?: boolean }[];
  repositories: { id: string; name: string }[];
}

export function supportsCodex(client: ConnectionChoices['clients'][number]) {
  return (
    client.id === 'https://chatgpt.com/oauth/codex/client.json' && client.nativeLoopback === true
  );
}

export interface SavedSelection {
  id: string;
  expiresAt: string;
  launchUrl: string | null;
  resourceUrl?: string;
}

export interface RepositoryDelegation {
  id: string;
  clientName: string;
  mode: DelegationMode;
  branch: string | null;
  expiresAt: string | null;
  revoked: boolean;
  needsPolicy?: boolean;
  legacy?: boolean;
}

export interface ConnectedApp {
  id: string;
  clientId?: string;
  clientName: string;
  mode: DelegationMode;
  allProjects: boolean;
  writableBranch?: string | null;
  projects: { id: string; name: string }[];
  expiresAt: string | null;
}

/** The most projects one app connection can name. All projects has no limit. */
export const maxSelectedProjects = 40;

export interface ConsentDecision {
  decision: 'approve' | 'cancel';
  previewVersion: string;
  projectId?: string;
  branch?: string;
  projects?: 'all' | string[];
  branchOnly?: boolean;
  mode: DelegationMode;
  days: DelegationDays;
}

export interface DelegationUpdate {
  days: DelegationDays;
  mode: DelegationMode;
  branch: string | null;
}

export function permittedModes(scope: DelegationMode): DelegationMode[] {
  return scope === 'read'
    ? ['read']
    : scope === 'prepare'
      ? ['read', 'prepare']
      : ['read', 'prepare', 'commit'];
}
