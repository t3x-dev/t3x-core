import type { CommitDisplayFields } from '@t3x-dev/api-client';

/**
 * Shared text formatters used across pages.
 *
 * Centralises shortHash, relativeTime, and formatDate so every page
 * renders them identically.
 */

/** Truncate a sha256-prefixed hash to 7 visible hex chars (Git convention). */
export function shortHash(hash: string): string {
  return hash.replace('sha256:', '').slice(0, 7);
}

/** Display label for a commit hash when the hash value needs an explicit prefix. */
export function commitHashLabel(hash: string): string {
  return `hash:${shortHash(hash)}`;
}

export function commitByline(
  commit: CommitDisplayFields & {
    author?: { type: string; name?: string; id?: string } | null;
  },
  /** Leave this out where the exact recorded identity matters, such as filter values. */
  actorName?: (id: string) => string | undefined
): string {
  const actor = commit.committed_by ?? commit.decided_by;
  if (actor) {
    const label =
      actorName?.(actor.id) ??
      (actor.id.startsWith(`${actor.kind}:`) ? actor.id : `${actor.kind} ${actor.id}`);
    return `${commit.committed_by ? 'Committed' : 'Decided'} by ${label}`;
  }
  const legacy = commit.author;
  return (
    legacy?.name ||
    legacy?.id ||
    (legacy?.type === 'unknown' ? null : legacy?.type) ||
    'Author not recorded'
  );
}

/** Older Workspace reviews recorded a count instead of a description of the change. */
export const workspaceMessage =
  /^Review \d+ (?:authoring|structured) Workspace changes\.$|^Review Workspace draft$/;

/** A conversation title is source context, never a substitute for a committed description. */
export function commitTitle(message: string | null | undefined, operationCount?: number): string {
  const recorded = message?.trim();
  if (recorded) return workspaceMessage.test(recorded) ? 'Workspace submission' : recorded;
  return operationCount === undefined
    ? 'No commit message'
    : `Recorded effect · ${operationCount} operation${operationCount === 1 ? '' : 's'}`;
}

/** Human-friendly relative time string from an ISO-8601 timestamp. */
export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

const commitTime = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Comparable local dates and exact times for revisions committed seconds apart. */
export function historyTime(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? commitTime.format(date) : 'Time unknown';
}

/** Full locale date-time string (used in tooltips). */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString();
}
