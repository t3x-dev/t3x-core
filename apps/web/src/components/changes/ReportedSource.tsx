import type { ReactNode } from 'react';
import { lacksSource, reportedSourceHref } from '@/domain/workspaces/reportedSource';

/** What an AI tool said led to an edit, and how far to trust it. */
export function ReportedSource({
  action,
  source,
  confirmedBy,
  children,
}: {
  action: { channel: string };
  source?: { quote: string; url?: string };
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
      <p>
        {confirmedBy
          ? `Source confirmed by ${confirmedBy}`
          : 'Source reported by AI, not confirmed'}
        {href && (
          <>
            {' · '}
            <a
              className="underline"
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
