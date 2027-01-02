import type { WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { authoringSemanticPath } from './authoringSemanticPath';
import { readCommentAddress } from './reportedSource';

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function strings(value: unknown) {
  return list(value).filter((item): item is string => typeof item === 'string' && !!item.trim());
}

// Only project-owned resources with a known descriptor can resolve a turn. Never
// turn untrusted URIs into links, or substitute today's selected materials.
function source(projectId: string, value: unknown) {
  const resource = record(value);
  if (typeof resource?.uri !== 'string') return [];
  const prefix = 't3x://projects/' + encodeURIComponent(projectId) + '/';
  if (!resource.uri.startsWith(prefix)) return [];
  const comment = readCommentAddress(projectId, resource.uri);
  if (comment) return [{ name: comment.id, pullRequest: comment.pullRequest }];
  try {
    const [area, id, kind, key, ...rest] = resource.uri.slice(prefix.length).split('/');
    if (!id || rest.length) return [];
    const name = decodeURIComponent(id);
    if (area === 'materials' && kind === 'pages' && /^[1-9]\d*$/.test(key ?? ''))
      return [{ name, page: Number(key) }];
    if (area === 'materials' && kind === undefined) return [{ name }];
    if (area !== 'conversations' || kind !== 'turns' || !key) return [];
    const hash = decodeURIComponent(key);
    if (!/^(sha256:)?[0-9a-f]{64}$/.test(hash)) return [];
    return [{ name, hash }];
  } catch {
    return [];
  }
}
export interface SourceExcerpt {
  name: string;
  /** A message of a conversation. */
  hash?: string;
  /** A page of a file. */
  page?: number;
  /** A comment on this pull request. */
  pullRequest?: number;
  quote?: string;
  occurrence?: number;
}
function excerpts(projectId: string, value: unknown): SourceExcerpt[] {
  return list(value).flatMap((item) => {
    const evidence = record(item);
    const locator = record(evidence?.locator);
    const target = locator?.scheme === 't3x.text-quote/v1' ? record(locator.value) : undefined;
    const quote = target?.quote;
    const index = target?.occurrence ?? 0;
    const exact =
      typeof quote === 'string' &&
      quote.length > 0 &&
      typeof index === 'number' &&
      Number.isSafeInteger(index) &&
      index >= 0
        ? { quote, occurrence: index }
        : {};
    return source(projectId, evidence?.resource).map((resource) => ({ ...resource, ...exact }));
  });
}
export type Generated = Pick<WorkspaceAuthoringAction, 'generation'> &
  Partial<Pick<WorkspaceAuthoringAction, 'words' | 'wordsRemoval'>>;

const semantic = (path: string) => authoringSemanticPath(path) ?? path;
/** The parts of the file that only hold what people write. */
const HOLDER = /^(domain|version|content(\/(trees|relations))?)$/;

/** Whether a binding wrote this value, something inside it, or what holds it. */
function writes(paths: readonly string[], place: string) {
  const at = semantic(place);
  return paths.some((path) => {
    if (HOLDER.test(path)) return false;
    const written = semantic(path);
    return written === at || written.startsWith(`${at}/`) || at.startsWith(`${written}/`);
  });
}

/** With a place, only the sources of that value, when T3X recorded which ones they are. */
export function actionSources(projectId: string, action: Generated, place?: string) {
  const prep = record(action.generation?.preparation);
  const all = list(prep?.bindings).flatMap((item, index) => {
    const binding = record(item);
    if (!binding) return [];
    const reason = typeof binding.reason === 'string' ? binding.reason : undefined;
    const paths = strings(binding.paths);
    const evidence = excerpts(projectId, binding.evidence);
    const assumptions = strings(binding.assumptions);
    return reason || evidence.length || assumptions.length
      ? [{ index, paths, reason, evidence, assumptions }]
      : [];
  });
  const own = place === undefined ? [] : all.filter(({ paths }) => writes(paths, place));
  const bindings = own.length ? own : all;
  const context: SourceExcerpt[] = list(record(prep?.context)?.sources).flatMap((value) =>
    source(projectId, value)
  );
  const related = context.filter(
    (source) =>
      !all.some((binding) =>
        binding.evidence.some(
          (item) =>
            item.hash === source.hash && item.name === source.name && item.page === source.page
        )
      )
  );
  return { bindings, related };
}

const LISTED = 3;
/** The values that a change writes, without the parts of the file that only hold them. */
export function writtenPlaces(paths: readonly string[]): string {
  const names = paths.flatMap((path) => (HOLDER.test(path) ? [] : [semantic(path)]));
  const values = [...new Set(names)].filter(
    (name) => !names.some((other) => other.startsWith(`${name}/`))
  );
  const more = values.length - LISTED;
  return [
    ...values.slice(0, LISTED).map((name) => name.split('/').slice(-2).join(' › ')),
    ...(more > 0 ? [`${more} more`] : []),
  ].join(', ');
}

export function excerptOffset(text: string, source: SourceExcerpt) {
  const { quote, occurrence = 0 } = source;
  if (!quote) return -1;
  let from = 0;
  for (let n = 0; n <= occurrence; n++) {
    const found = text.indexOf(quote, from);
    if (found < 0 || n === occurrence) return found;
    from = found + quote.length;
  }
  return -1;
}
