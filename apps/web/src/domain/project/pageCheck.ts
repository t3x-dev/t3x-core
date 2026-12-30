import type { PageDesignView } from '@t3x-dev/api-client';

type PageCheck = NonNullable<PageDesignView['check']>;

export const pageCheckResult = ({ matched, total }: PageCheck) =>
  `${matched} of ${total} ${total === 1 ? 'value matches' : 'values match'}`;

/** The field whose line a link from a page asks for, written the way YAML lines name theirs. */
export function sharedLine(search: Pick<URLSearchParams, 'get'> | null): string | null {
  if (search?.get('share') !== 'yaml') return null;
  try {
    const place: unknown = JSON.parse(search.get('line') ?? '');
    return Array.isArray(place) ? place.join('/') : '';
  } catch {
    return '';
  }
}

/** A number shows as a number. Quotes would read as part of the value. */
export function plainNumber(text: string | null): string | number | undefined {
  if (text === null) return undefined;
  return text !== '' && String(Number(text)) === text ? Number(text) : text;
}

/** What a person sends to their own Claude or Codex. The app reads the rest from T3X. */
export function designRequest(path: string | undefined, name: string, branch = 'main') {
  const address = path && !path.startsWith('/project/') ? decodeURIComponent(path.slice(1)) : name;
  const on = branch === 'main' ? '' : ` on branch ${branch}`;
  return `Use T3X to design a page for ${address}${on}, and send it to me for approval.`;
}
