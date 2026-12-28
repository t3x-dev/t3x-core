import type { ReactNode } from 'react';
import {
  lacksSource,
  type ReportedFile,
  reportedFileCheck,
  reportedSourceHref,
  sourceFileHref,
} from '@/domain/workspaces/reportedSource';

/** What an AI tool said led to an edit, and how far to trust it. */
export function ReportedSource({
  action,
  projectId,
  source,
  confirmedBy,
  children,
}: {
  action: { channel: string };
  projectId: string;
  source?: { quote: string; url?: string; file?: ReportedFile };
  confirmedBy?: string;
  children?: ReactNode;
}) {
  if (lacksSource(action, source))
    return (
      <p className="text-[var(--status-warning)]">
        No source given. The AI did not say what led to this change.
      </p>
    );
  if (!source) return null;
  const href = reportedSourceHref(source.url);
  return (
    <div className="space-y-1">
      <blockquote className="border-l-2 border-[var(--stroke-default)] pl-3 whitespace-pre-wrap text-[var(--text-primary)] [overflow-wrap:anywhere]">
        {source.quote}
      </blockquote>
      {source.file && (
        <p className="[overflow-wrap:anywhere]">
          <a
            className="underline!"
            href={sourceFileHref(projectId, source.file)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {source.file.name}
            {source.file.page ? `, page ${source.file.page}` : ''}
          </a>
          {' · '}
          <span
            className={source.file.check === 'found' ? undefined : 'text-[var(--status-warning)]'}
          >
            {reportedFileCheck(source.file)}
          </span>
        </p>
      )}
      <p>
        {confirmedBy
          ? `Source confirmed by ${confirmedBy}`
          : 'Source reported by AI, not confirmed'}
        {href && (
          <>
            {' · '}
            <a
              className="underline!"
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              title={href}
            >
              Open original ({new URL(href).host})
            </a>
          </>
        )}
        {children}
      </p>
    </div>
  );
}
