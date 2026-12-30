import { ClipboardCheck, GitPullRequest, Workflow } from 'lucide-react';
import Link from 'next/link';
import { SchemaMark } from '@/components/icons/SchemaMark';
import { CheckBlocks } from '@/components/page/Facts';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import { type CheckRecord, checkRecordView, checksHref, textValue } from '@/domain/project/checks';
import {
  recordGroups,
  recordLabel,
  runPlace,
  runResult,
  runSubject,
  runTitle,
} from '@/domain/project/runRecords';

const icons = {
  review: ClipboardCheck,
  validation: Workflow,
  schema: SchemaMark,
  'pull-request': GitPullRequest,
};

export function RunRecords({
  records,
  projectId,
  repositoryPath,
  returnTo,
  onNavigate,
  matchedCommit,
  filtered,
}: {
  records: CheckRecord[];
  matchedCommit?: { id: string; number: string };
  filtered: boolean;
  projectId: string;
  repositoryPath?: string;
  returnTo: string;
  onNavigate: (href: string) => void;
}) {
  function link(record: CheckRecord) {
    const href = checksHref(projectId, {
      repositoryPath,
      recordId: record.address ?? record.id,
      returnTo,
    });
    return { href, onNavigate: () => onNavigate(href) };
  }
  return (
    <section aria-label="Run records">
      <ItemList label="Check results" columns={['Record', 'Result', 'Where', 'Status', 'Time']}>
        {recordGroups(records, filtered).map(({ record, earlier }) => {
          const view = checkRecordView(record);
          const { value, status, checks } = runResult(record, view);
          const Icon = icons[record.kind];
          const label = recordLabel(record);
          const pr = record.kind === 'pull-request';
          const title = (pr && textValue(record.payload.title)) || runTitle(record);
          const place = runPlace(record, view);
          const commit =
            matchedCommit && view.commit === matchedCommit.id
              ? `Commit #${matchedCommit.number}`
              : '';
          return (
            <ItemRow
              key={record.id}
              {...link(record)}
              name={title}
              icon={<Icon aria-hidden="true" />}
              value={[value, commit].filter(Boolean).join(', ')}
              quiet={!checks.length}
              bar={checks.length > 1 ? <CheckBlocks checks={checks} /> : undefined}
              who={label === title ? place : [label, !pr && place].filter(Boolean).join(', ')}
              whoTitle={runSubject(record, view)}
              status={status}
              time={record.created_at}
              note={
                earlier && (
                  <Link {...link(earlier)} title={new Date(earlier.created_at).toLocaleString()}>
                    Before the decision: {recordLabel(earlier)}
                  </Link>
                )
              }
            />
          );
        })}
      </ItemList>
    </section>
  );
}
