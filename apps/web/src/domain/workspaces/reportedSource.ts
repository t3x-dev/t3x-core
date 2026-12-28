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

/** What T3X checked by itself. It never says that the words justify the change. */
export function reportedFileCheck({ check, page, addedByAgent }: ReportedFile): string {
  const result =
    check === 'found'
      ? `T3X found these words ${page ? 'on this page' : 'in this file'}`
      : 'T3X could not check these words. Look at the original.';
  return addedByAgent ? `${result} · File added by AI` : result;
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

/** Where the words are, how to open them, and what T3X could check. */
export function describeReportedSource(
  projectId: string,
  { file, url }: ReportedSourceDetails
): {
  kind: 'file' | 'web' | 'chat';
  name: string;
  open?: { href: string; label: string };
  check: { found: boolean; text: string };
} {
  if (file)
    return {
      kind: 'file',
      name: file.page ? `${file.name}, page ${file.page}` : file.name,
      open: {
        href: sourceFileHref(projectId, file),
        label: file.page ? 'Open page' : 'Open file',
      },
      check: { found: file.check === 'found', text: reportedFileCheck(file) },
    };
  const href = reportedSourceHref(url);
  const host = href ? new URL(href).host : '';
  const chat = CHAT_APPS[host];
  if (href && !chat)
    return {
      kind: 'web',
      name: `Web page, ${host}`,
      open: { href, label: 'Open page' },
      check: { found: false, text: 'T3X did not read this page. Check the words yourself.' },
    };
  return {
    kind: 'chat',
    name: chat || 'Conversation outside T3X, no link given',
    ...(href ? { open: { href, label: 'Open link' } } : {}),
    check: { found: false, text: 'T3X cannot read this chat. Check the words yourself.' },
  };
}

/** The same details for words that T3X's own AI cited, once T3X has found them in the file. */
export function describeQuoteLocation(
  projectId: string,
  location:
    | { material_id: string; name: string; has_file: boolean; found: boolean; pages: number[] }
    | null
    | undefined
) {
  if (location === undefined) return {};
  if (location === null)
    return { check: { found: false, text: 'T3X could not open this file to check the words.' } };
  const { name, pages, found } = location;
  const page = pages[0];
  const file = { materialId: location.material_id, name, page };
  return {
    name: page ? `${name}, page ${page}` : name,
    ...(location.has_file && {
      open: {
        href: sourceFileHref(projectId, file),
        label: page ? 'Open page' : 'Open file',
      },
    }),
    check: {
      found,
      text: !found
        ? 'T3X could not find these words. Look at the original.'
        : pages.length > 1
          ? `T3X found these words on pages ${pages.join(', ')}`
          : `T3X found these words ${page ? 'on this page' : 'in this file'}`,
    },
  };
}
