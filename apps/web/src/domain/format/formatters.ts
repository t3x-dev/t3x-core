import type { CommitDisplayFields } from '@t3x-dev/api-client';
import { changeHeadline, operationCrumbs } from '@/domain/changes/changePresentation';
import { composeActorLabel } from '@/domain/composePresentation';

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

/** Who made this commit, by name alone, for a list. */
export function commitActor(
  commit: Parameters<typeof commitByline>[0],
  actorName: (id: string) => string | undefined
) {
  const actor = commit.committed_by ?? commit.decided_by;
  if (!actor) return commit.author?.name ?? commit.author?.id;
  // An account code is not a name, also while the name is still on its way.
  if (actor.id.startsWith('user:')) return actorName(actor.id) ?? composeActorLabel(actor.id);
  return actorName(actor.id) ?? actor.id.replace(/^\w+:/, '');
}

/** A merge joins two versions, and its record names the person who merged them. */
export const isMerge = (commit: object) =>
  'parents' in commit && Array.isArray(commit.parents) && commit.parents.length > 1;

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
      actorName?.(actor.id)?.replace(/^You$/, 'you') ??
      (actor.id.startsWith(`${actor.kind}:`) ? actor.id : `${actor.kind} ${actor.id}`);
    // A filter value names the recorded role, so only a shown name says what the person did.
    const did =
      actorName && isMerge(commit) ? 'Merged' : commit.committed_by ? 'Committed' : 'Decided';
    return `${did} by ${label}`;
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

/** T3X counted these fields itself. Later versions can count the same change differently. */
export const countedMessage =
  /^(?:Add|Edit|Update|Remove|Change) \d+ fields in \d+ places(?: and update Schema)?$/;

/**
 * A conversation title is source context, never a substitute for a committed description. Without
 * a message, the fields that changed name the commit.
 */
export function commitTitle(
  message: string | null | undefined,
  operationCount?: number,
  paths?: readonly string[]
): string {
  const recorded = message?.trim();
  if (recorded) return workspaceMessage.test(recorded) ? 'Workspace submission' : recorded;
  if (paths?.length)
    return changeHeadline(
      paths.map((path) => ({ kind: 'edited', crumbs: operationCrumbs(path) })),
      true
    );
  return operationCount === undefined
    ? 'No commit message'
    : `No message · ${operationCount} edit${operationCount === 1 ? '' : 's'}`;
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

const itemDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const itemYear = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** The time in a list row: how long ago for the last day, then the date. */
export function itemTime(iso: string): string {
  const date = new Date(iso);
  const age = Date.now() - date.getTime();
  if (age < 86_400_000) return relativeTime(iso);
  return (date.getFullYear() === new Date().getFullYear() ? itemDate : itemYear).format(date);
}

/** How many of these times fall on each of the last seven days, oldest first. */
export function perDay(times: readonly string[], now = Date.now()): number[] {
  const today = new Date(now);
  const days = Array.from({ length: 7 }, (_, index) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + index).getTime()
  );
  const counts = days.map(() => 0);
  for (const iso of times) {
    const time = Date.parse(iso);
    const day = days.findLastIndex((start) => time >= start);
    if (day >= 0) counts[day]!++;
  }
  return counts;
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
