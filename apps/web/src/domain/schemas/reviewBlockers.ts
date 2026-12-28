import type { StudioPreview } from '@t3x-dev/api-client';

export interface ReviewBlocker {
  /** The section or field it is about, when there is one. */
  path?: string;
  message: string;
}

/** Why a schema cannot go to review, in the order a person would fix it. Empty when it can. */
export function reviewBlockers({
  report,
  adoption,
  impact,
}: Pick<StudioPreview, 'report' | 'adoption' | 'impact'>): ReviewBlocker[] {
  if (report.valid && adoption.allowed && impact?.status !== 'blocked') return [];
  const found: ReviewBlocker[] = [];
  const add = (message: string, path?: string) => {
    const place = path && !path.startsWith('$') ? path : undefined;
    if (!found.some((item) => item.message === message && item.path === place))
      found.push({ message, path: place });
  };
  for (const issue of report.issues) if (issue.blocking) add(issue.message, issue.path);
  if (!adoption.allowed) add(adoption.reason ?? 'A module in this schema cannot be used here.');
  // An invalid schema is not checked against the saved values, so that is not a second reason.
  if (report.valid && impact?.status === 'blocked')
    for (const item of impact.items) if (item.kind === 'blocked') add(item.message, item.path);
  return found.length ? found : [{ message: 'The schema did not pass its checks.' }];
}
