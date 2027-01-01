import { getProjectIdRepoPath, pullRequestsHref } from '@/domain/project/repoPath';

/** Only a web address may become a link: this value was sent by an AI tool. */
export function reportedSourceHref(url: string | undefined): string | undefined {
  if (!url) return;
  try {
    const { protocol, href } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? href : undefined;
  } catch {
    return undefined;
  }
}

/** The permanent address of a comment on a pull request in this project. */
export function readCommentAddress(projectId: string, uri: string | undefined) {
  const prefix = `t3x://projects/${encodeURIComponent(projectId)}/pull-requests/`;
  if (!uri?.startsWith(prefix)) return;
  const [, number, id] = uri.slice(prefix.length).match(/^([1-9]\d*)\/comments\/([\w-]+)$/) ?? [];
  return id ? { pullRequest: Number(number), id } : undefined;
}

/**
 * T3X finds the words of a comment itself, so nobody has to check them. Every other source is
 * outside T3X. Only the server writes a `t3x:` address, a tool cannot send one.
 */
export function needsVerification(source: { url?: string } | undefined): boolean {
  return !!source && !source.url?.startsWith('t3x:');
}

/** A comment opens on the page of its pull request. */
export function describeComment(projectId: string, pullRequest: number) {
  return {
    kind: 'comment',
    name: `Comment on pull request ${pullRequest}`,
    open: {
      href: pullRequestsHref(projectId, getProjectIdRepoPath(projectId), pullRequest),
      label: 'Open pull request',
    },
  } satisfies SourceDescription;
}

/** An edit made through a connected tool should say what led to it. Other edits happen in T3X. */
export function lacksSource(action: { channel: string }, source: unknown): boolean {
  return action.channel === 'mcp' && !source;
}

export interface ReportedFile {
  materialId: string;
  name: string;
  page?: number;
  check: 'found' | 'unreadable';
  addedByAgent: boolean;
  /** The original text on each side of the quote. */
  before?: string;
  after?: string;
}

export interface ReportedSourceDetails {
  quote: string;
  url?: string;
  file?: ReportedFile;
}

const CHAT_APPS: Record<string, string> = {
  'chatgpt.com': 'ChatGPT conversation',
  'chat.openai.com': 'ChatGPT conversation',
  'claude.ai': 'Claude conversation',
};

/** Opens the unchanged original. Browsers show a PDF at the page after `#page=`. */
export function sourceFileHref(
  projectId: string,
  file: Pick<ReportedFile, 'materialId' | 'page'>
): string {
  const href = `/api/v1/projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(file.materialId)}/file`;
  return file.page ? `${href}#page=${file.page}` : href;
}

/** The Review API uses its own field names. */
export function reviewedFile(
  file:
    | {
        material_id: string;
        name: string;
        page?: number;
        check: 'found' | 'unreadable';
        added_by_agent: boolean;
        before?: string;
        after?: string;
      }
    | undefined
): ReportedFile | undefined {
  return (
    file && {
      materialId: file.material_id,
      name: file.name,
      page: file.page,
      check: file.check,
      addedByAgent: file.added_by_agent,
      before: file.before,
      after: file.after,
    }
  );
}

export interface SourceDescription {
  kind: 'file' | 'web' | 'chat' | 'comment';
  name: string;
  open?: { href: string; label: string };
  /** A plain fact that helps a person check the source. */
  fact?: string;
}

function openFile(projectId: string, file: Pick<ReportedFile, 'materialId' | 'page'>) {
  return {
    href: sourceFileHref(projectId, file),
    label: file.page ? `Open page ${file.page}` : 'Open file',
  };
}

/** Where the words are and how to open them. Only a person can say that a source is right. */
export function describeReportedSource(
  projectId: string,
  { file, url }: ReportedSourceDetails
): SourceDescription {
  if (file)
    return {
      kind: 'file',
      name: file.page ? `${file.name}, page ${file.page}` : file.name,
      open: openFile(projectId, file),
      fact: file.addedByAgent ? 'The AI added this file.' : undefined,
    };
  const comment = readCommentAddress(projectId, url);
  if (comment) return describeComment(projectId, comment.pullRequest);
  const href = reportedSourceHref(url);
  const host = href ? new URL(href).host : '';
  const chat = CHAT_APPS[host];
  if (href && !chat)
    return { kind: 'web', name: `Web page, ${host}`, open: { href, label: 'Open page' } };
  return {
    kind: 'chat',
    name: chat || 'Conversation outside T3X',
    ...(href ? { open: { href, label: 'Open conversation' } } : { fact: 'No link was given.' }),
  };
}

/** The same details for words that T3X's own AI cited, once T3X has looked in the file. */
export function describeQuoteLocation(
  projectId: string,
  location:
    | {
        material_id: string;
        name: string;
        has_file: boolean;
        source_url?: string;
        saved_at?: string;
        found: boolean;
        pages: number[];
      }
    | null
    | undefined
): Partial<SourceDescription> {
  if (location === undefined) return {};
  if (location === null) return { fact: 'T3X could not open this file.' };
  const { name, pages, found } = location;
  const page = pages[0];
  const href = reportedSourceHref(location.source_url);
  if (href)
    return {
      kind: 'web',
      name,
      open: { href, label: 'Open page' },
      fact: !found
        ? 'T3X did not find these words in its copy of the page.'
        : location.saved_at
          ? `Copied on ${new Date(location.saved_at).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' })}`
          : undefined,
    };
  return {
    name: page ? `${name}, ${pages.length > 1 ? 'pages' : 'page'} ${pages.join(', ')}` : name,
    ...(location.has_file && {
      open: openFile(projectId, { materialId: location.material_id, page }),
    }),
    ...(!found && { fact: 'T3X did not find these words in the file.' }),
  };
}
