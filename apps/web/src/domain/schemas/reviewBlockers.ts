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

/** Rules that cannot both hold, in the words of the page. */
const contradictions: readonly [RegExp, string][] = [
  [/\.minimum cannot be greater than/, 'The lowest number is above the highest number.'],
  [/\.minLength cannot be greater than/, 'The shortest length is above the longest length.'],
  [/\.pattern must be a valid regex/, 'The pattern is not a valid expression.'],
];

/** The server refuses to read a schema that contradicts itself, and names the place in its message. */
export function unreadableSchema(error: string | undefined): ReviewBlocker | undefined {
  const found = /^INVALID_SCHEMA: ([\s\S]+)$/.exec(error ?? '')?.[1];
  if (!found) return undefined;
  const place = /^nodes((?:\.[\w-]+)+)/.exec(found)?.[1]?.slice(1).split('.');
  const path: string[] = [];
  // nodes.trip.children.day.slots.budget.minimum is the field trip/day/budget.
  for (let i = 0; place && i < place.length; i += 2) {
    path.push(place[i]!);
    if (place[i + 1] !== 'children' && place[i + 1] !== 'slots') break;
    if (place[i + 1] === 'slots') {
      if (place[i + 2]) path.push(place[i + 2]!);
      break;
    }
  }
  const words = contradictions.find(([pattern]) => pattern.test(found))?.[1];
  return {
    path: path.length ? path.join('/') : undefined,
    message: words ?? found.replace(/\bnodes(?:\.[\w-]+)*\.([\w-]+)/g, '$1'),
  };
}
