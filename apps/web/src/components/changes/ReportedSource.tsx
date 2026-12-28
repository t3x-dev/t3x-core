import type { ReactNode } from 'react';
import {
  describeReportedSource,
  lacksSource,
  type ReportedSourceDetails,
} from '@/domain/workspaces/reportedSource';
import { SourceBox } from './SourceBox';

/** What an AI tool said led to an edit, and how far to trust it. */
export function ReportedSource({
  action,
  projectId,
  source,
  note,
  confirmedBy,
  children,
}: {
  action: { channel: string };
  projectId: string;
  source?: ReportedSourceDetails;
  /** The reason the AI gave for its edit. */
  note?: string;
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
  return (
    <SourceBox
      {...describeReportedSource(projectId, source)}
      quote={source.quote}
      before={source.file?.before}
      after={source.file?.after}
      note={note}
    >
      <p>
        {confirmedBy
          ? `Source confirmed by ${confirmedBy}`
          : 'Source reported by AI, not confirmed'}
        {children}
      </p>
    </SourceBox>
  );
}
