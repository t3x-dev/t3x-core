import type { ProjectIssue } from '@t3x-dev/api-client';
import { displayName, pathSteps } from '@/domain/changes/changePresentation';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { valueText } from '@/domain/format/valueText';
import { repositoryBranchHref } from './repoPath';
import { isConfigFileName } from './stateDirectory';
import { stateAddress } from './stateNodeHistory';
import { readStatePointValue } from './stateViewModel';

export type {
  ProjectIssue,
  ProjectIssueDetail,
  ProjectIssuePage,
} from '@t3x-dev/api-client';

/**
 * How a person reads the issues: as someone with access to the project, or as anyone who may read a
 * public project, signed in or not.
 */
export type IssueViewer = 'team' | 'visitor' | 'guest';

export type IssueState = ProjectIssue['status'];

export const issueHref = (repositoryPath: string, number: number | string) =>
  `${repositoryPath}/issues/${number}`;

/** The form for a new issue. With a place, the issue is about the value there. */
export function newIssueHref(repositoryPath: string, about?: { path: string; branch: string }) {
  const query = new URLSearchParams({ new: '1' });
  if (about) {
    query.set('about', about.path);
    if (about.branch !== 'main') query.set('on', about.branch);
  }
  return `${repositoryPath}/community?${query}`;
}

/**
 * The place an issue can keep. An item of a list has only a position, which changes with the list,
 * so an issue about it is about the list.
 */
export function lastingPlace(content: Parameters<typeof readStatePointValue>[0], path: string) {
  const steps = path.split('/');
  for (let end = 1; end < steps.length; end++) {
    const above = steps.slice(0, end).join('/');
    if (Array.isArray(readStatePointValue(content, above).value)) return above;
  }
  return path;
}

export const issueStatus = (state: IssueState): ItemStatus =>
  state === 'open' ? 'Needs decision' : 'Done';

/** The place as a person reads it, such as "bookings.yaml › Hotel". */
export function placeName(path: string) {
  const steps = pathSteps(path);
  // A file name is enough to find a value. What holds the file is not something a person reads.
  const file = steps.findIndex(isConfigFileName);
  return steps.slice(Math.max(file, 0)).map(displayName).join(' › ');
}

/** The place an issue is about, and the value it had when it was raised. */
export function aboutText({ about }: Pick<ProjectIssue, 'about'>) {
  if (!about) return 'Whole project';
  const value = about.value === undefined ? '' : valueText(about.value);
  return value ? `${placeName(about.path)}, ${value}` : placeName(about.path);
}

export const placeHref = (repositoryPath: string, path: string, branch: string) =>
  repositoryBranchHref(
    repositoryPath,
    '',
    branch,
    new URLSearchParams({ view: 'structure', field: stateAddress(path) })
  );

/** The issues that the merge of a pull request closes. The server reads the same words. */
export function fixedIssueNumbers(text: string): number[] {
  const found = text.matchAll(
    /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?):?\s+#([1-9]\d{0,8})\b/gi
  );
  return [...new Set([...found].map((match) => Number(match[1])))];
}

/** Adds the words that close an issue to a description, as people write them on GitHub. */
export function withFixedIssue(description: string, number: number) {
  if (fixedIssueNumbers(description).includes(number)) return description;
  const text = description.trimEnd();
  return `${text}${text && '\n\n'}Fixes #${number}`;
}

/** Issues about a value that changes here come first. */
export function issuesToFix<T extends Pick<ProjectIssue, 'about'>>(
  issues: readonly T[],
  paths: readonly string[]
) {
  const changed = new Set(paths.map(placeName));
  const rows = issues.map((issue) => ({
    issue,
    changedHere: !!issue.about && changed.has(placeName(issue.about.path)),
  }));
  return [...rows.filter((row) => row.changedHere), ...rows.filter((row) => !row.changedHere)];
}

/** Splits a text at each "#5", so that the number can be a link. */
export function numberedWords(text: string): { text: string; number?: string }[] {
  const parts: { text: string; number?: string }[] = [];
  let end = 0;
  for (const match of text.matchAll(/(?<![\w#&/])#([1-9]\d{0,8})\b/g)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: match[0], number: match[1] });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
