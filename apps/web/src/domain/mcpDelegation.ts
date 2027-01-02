/** `prepare` proposes changes, and `commit` also merges the approved ones. */
export type DelegationMode = 'read' | 'prepare' | 'commit';

/** What an app may do. The Schema needs its own permission on top of a writing mode. */
export interface AppAccess {
  mode: DelegationMode;
  schemaWrite: boolean;
}

export const accessModules = [
  { id: 'state', name: 'State', detail: 'Edit drafts and propose changes.' },
  { id: 'schema', name: 'Schema', detail: 'Change the rules that content follows.' },
  {
    id: 'review',
    name: 'Pull requests',
    detail:
      'Commit on a branch, never straight to main, open pull requests, and merge where the project allows it.',
  },
] as const;
export type AccessModule = (typeof accessModules)[number]['id'];

export function canWrite({ mode, schemaWrite }: AppAccess, module: AccessModule) {
  if (module === 'review') return mode === 'commit';
  return mode !== 'read' && (module === 'state' || schemaWrite);
}

export const writableModules = (access: AppAccess) =>
  accessModules.map(({ id }) => id).filter((id) => canWrite(access, id));

/** Schema and Review work through drafts, so they need State, and end with it. */
export function withModule(access: AppAccess, module: AccessModule, write: boolean): AppAccess {
  const drafts = access.mode === 'read' ? 'prepare' : access.mode;
  if (module === 'schema') return { mode: write ? drafts : access.mode, schemaWrite: write };
  if (module === 'review')
    return { ...access, mode: write ? 'commit' : drafts === 'commit' ? 'prepare' : access.mode };
  return write ? { ...access, mode: drafts } : { mode: 'read', schemaWrite: false };
}

export function accessLabel(access: AppAccess) {
  const names = accessModules.filter(({ id }) => canWrite(access, id)).map(({ name }) => name);
  if (names.length === accessModules.length) return 'Write';
  return names.length ? `Write ${names.join(' and ')}` : 'Read';
}

export type DelegationDays = 1 | 7 | 30 | 180;
export const durationLabel = (days: number) =>
  days === 180 ? '6 months' : `${days} ${days === 1 ? 'day' : 'days'}`;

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

export interface DelegationConsent extends AppAccess {
  status: AttemptStatus;
  previewVersion: string | null;
  account: { id: string; name: string };
  clientName: string;
  repositoryLocked: boolean;
  /** False when the app names its own project or branch. */
  severalAllowed: boolean;
  /** Set instead of `selected` for all projects or more than one. */
  several: { all: boolean; projects: { id: string; name: string }[]; detail: string } | null;
  repositories: { id: string; name: string; readOnly?: true }[];
  selected: {
    id: string;
    name: string;
    branch: string;
    outcome: 'eligible' | 'protected' | 'policy' | 'read_only' | 'unknown';
    detail: string;
    readinessDetail?: string;
  } | null;
  scope: DelegationMode;
  days: DelegationDays;
  branchOnly: boolean;
  priorGrant: { id: string; clientName: string; wider: boolean } | null;
  preselections: { id: string; projectId: string; repository: string; branch: string }[];
}

export interface ConnectionChoices {
  resourceUrl?: string;
  clients: { id: string; name: string; cimd?: boolean; nativeLoopback?: boolean }[];
  repositories: { id: string; name: string; readOnly?: true }[];
}

export function supportsCodex(client: ConnectionChoices['clients'][number]) {
  return (
    client.id === 'https://chatgpt.com/oauth/codex/client.json' && client.nativeLoopback === true
  );
}

/** Null for anything but a canonical MCP endpoint, because people paste this into a shell. */
export function codexCommand(url: string) {
  return /^https?:\/\/(?:[A-Za-z0-9.-]+|\[::1\])(?::\d+)?\/mcp$/.test(url)
    ? `codex mcp add t3x-remote --url ${url}`
    : null;
}

export interface SavedSelection {
  id: string;
  expiresAt: string;
  launchUrl: string | null;
  resourceUrl?: string;
}

export interface RepositoryDelegation extends AppAccess {
  id: string;
  clientName: string;
  branch: string | null;
  expiresAt: string | null;
  revoked: boolean;
  needsPolicy?: boolean;
  legacy?: boolean;
}

export interface ConnectedApp extends AppAccess {
  id: string;
  clientId?: string;
  clientName: string;
  allProjects: boolean;
  writableBranch?: string | null;
  projects: { id: string; name: string }[];
  expiresAt: string | null;
}

/** Whether a connected app may propose changes to a project. Reading alone is not enough. */
export function canProposeTo(app: ConnectedApp, projectId: string) {
  return (
    app.mode !== 'read' && (app.allProjects || app.projects.some(({ id }) => id === projectId))
  );
}

/** The most projects one app connection can name. All projects has no limit. */
export const maxSelectedProjects = 40;

export interface ConsentDecision extends AppAccess {
  decision: 'approve' | 'cancel';
  previewVersion: string;
  projectId?: string;
  branch?: string;
  projects?: 'all' | string[];
  branchOnly?: boolean;
  days: DelegationDays;
}

export interface DelegationUpdate extends AppAccess {
  days: DelegationDays;
  branch: string | null;
}
