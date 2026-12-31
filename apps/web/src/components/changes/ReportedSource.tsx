import type { ReactNode } from 'react';
import {
  describeReportedSource,
  lacksSource,
  needsVerification,
  type ReportedSourceDetails,
} from '@/domain/workspaces/reportedSource';
import { SourceBox, SourceLink, SourceStatement } from './SourceBox';

/** What an AI tool said led to an edit. */
export function ReportedSource({
  action,
  projectId,
  source,
  note,
  verifiedBy,
  panel,
  children,
}: {
  action: { channel: string };
  projectId: string;
  source?: ReportedSourceDetails;
  /** The reason the AI gave for its edit. */
  note?: string;
  verifiedBy?: string;
  panel?: boolean;
  children?: ReactNode;
}) {
  if (lacksSource(action, source)) return <p>No source given.</p>;
  if (!source) return null;
  const { kind, name, open, fact } = describeReportedSource(projectId, source);
  return (
    <SourceBox
      kind={kind}
      name={name}
      quote={source.quote}
      before={source.file?.before}
      after={source.file?.after}
      note={note}
      open={open}
      panel={panel}
    >
      {needsVerification(source) ? (
        <SourceStatement open={panel ? undefined : open} fact={fact} verifiedBy={verifiedBy}>
          {children}
        </SourceStatement>
      ) : (
        !panel && open && <SourceLink href={open.href}>{open.label}</SourceLink>
      )}
    </SourceBox>
  );
}
