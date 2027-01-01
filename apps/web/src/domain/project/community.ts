import type { CommitDisplayFields, NamespaceMembership, ProjectGrant } from '@t3x-dev/api-client';
import { commitTitle, isMerge, shortHash } from '@/domain/format/formatters';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
} from './repoPath';

type Principal = ProjectGrant['principal'];
type Member = Pick<NamespaceMembership, 'principal' | 'role' | 'status'>;
type Guest = Pick<ProjectGrant, 'principal' | 'role' | 'status'>;
type Proposal = {
  project_id: string;
  number: number;
  title: string;
  author_id: string;
  author_kind?: Principal['kind'];
  created_at: string;
};
type Revision = CommitDisplayFields & {
  project_id: string;
  hash: string;
  address_number?: string;
  committed_at: string;
};
export const contributionLimit = 20;

export type Collaborator = {
  principal: Principal;
  name: string;
  namespaceRole?: Member['role'];
  guestRole?: Guest['role'];
  duplicateName?: boolean;
};

export function collaborators<T extends Guest>(members: Member[], guests: T[]) {
  const people = new Map<string, Collaborator & { guest?: T }>();
  const names = new Map<string, number>();
  const find = (principal: Principal) => {
    const key = principal.kind + ':' + principal.principal_id;
    const previous = people.get(key);
    if (previous) return previous;
    const name = principal.display_name?.trim() || principal.principal_id;
    names.set(name, (names.get(name) ?? 0) + 1);
    const person: Collaborator & { guest?: T } = { name, principal };
    people.set(key, person);
    return person;
  };
  for (const member of members)
    if (member.status === 'active') find(member.principal).namespaceRole = member.role;
  for (const guest of guests)
    if (guest.status === 'active') {
      const person = find(guest.principal);
      person.guestRole = guest.role;
      person.guest = guest;
    }
  for (const person of people.values()) person.duplicateName = (names.get(person.name) ?? 0) > 1;
  return people;
}

export type Contribution = {
  id: string;
  label: string;
  title: string;
  href: string;
  time: string;
};

export function communityLocation(projectId: string, pathname: string, anchor: string) {
  const base = getCanonicalRepositoryPath(pathname);
  const destination = base
    ? base + '/community'
    : getProjectIdRepoPath(projectId) + '?tab=community';
  return destination + '#contribution-' + anchor;
}

// Trusted request actors have a distinct identity from display names and
// delegators. Unknown legacy ids do not identify a repository member.
function principalKey(kind: Principal['kind'] | undefined, id: string) {
  if (!kind || !id) return;
  const prefix = kind === 'human' ? 'user:' : kind + ':api-key:';
  if (id.startsWith(prefix) && id.length > prefix.length)
    return kind + ':' + id.slice(prefix.length);
}

export function recentContributions(
  projectId: string,
  pathname: string,
  prs: Proposal[],
  commits: Revision[]
) {
  const byPrincipal = new Map<string, Contribution[]>();
  const add = (key: string | undefined, item: Contribution) => {
    if (!key) return;
    const records = byPrincipal.get(key) ?? [];
    if (!records.some((row) => row.id === item.id)) records.push(item);
    byPrincipal.set(key, records);
  };
  for (const pr of prs) {
    if (pr.project_id !== projectId || !Number.isSafeInteger(pr.number) || pr.number < 1) continue;
    const id = 'pr-' + pr.number;
    const href = pullRequestsHref(projectId, pathname, pr.number, 'overview');
    add(principalKey(pr.author_kind, pr.author_id), {
      id,
      label: 'PR #' + pr.number,
      title: pr.title,
      time: pr.created_at,
      href: href + '&returnTo=' + encodeURIComponent(communityLocation(projectId, pathname, id)),
    });
  }
  for (const commit of commits) {
    if (commit.project_id !== projectId || !/^(sha256:)?[0-9a-f]{64}$/.test(commit.hash)) continue;
    // Some historical records only identify a decision. Match History's
    // byline and never credit that person with creating the commit.
    const actor = commit.committed_by ?? commit.decided_by;
    if (!actor) continue;
    const id = 'commit-' + commit.hash.replace(/^sha256:/, '');
    add(principalKey(actor.kind, actor.id), {
      id,
      label:
        (commit.committed_by || isMerge(commit) ? 'Commit ' : 'Decision on commit ') +
        (commit.address_number ? '#' + commit.address_number : shortHash(commit.hash)),
      title: commitTitle(commit.message, commit.operation_count, commit.changed_paths),
      time: commit.committed_at,
      href: getProjectIdHistoryPath(projectId, {
        repositoryPath: getCanonicalRepositoryPath(pathname),
        commit: commit.hash,
        branch: 'all',
        returnTo: communityLocation(projectId, pathname, id),
      }),
    });
  }
  for (const records of byPrincipal.values())
    records.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return byPrincipal;
}
