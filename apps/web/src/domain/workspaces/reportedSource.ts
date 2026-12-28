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
}

/** Opens the unchanged original. Browsers show a PDF at the page after `#page=`. */
export function sourceFileHref(projectId: string, file: ReportedFile): string {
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
    }
  );
}
