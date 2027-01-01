import type { WorkspaceMove } from '@t3x-dev/api-client';
import { useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { ChangeTally } from '@/components/changes/ChangeTally';
import { VersionStory } from '@/components/diff/VersionStory';
import { type ChangeKind, storedCrumbs } from '@/domain/changes/changePresentation';
import { moveChange } from '@/domain/changes/moves';
import type { StructuredDiffChange } from '@/domain/diff/structuredStateDiff';
import type { ApiCommit } from '@/types/api';
import styles from './ProjectReviewsCreate.module.css';

const page = 20;
const kinds = { added: 'added', modified: 'edited', removed: 'removed' } as const satisfies Record<
  StructuredDiffChange['kind'],
  ChangeKind
>;

interface PreviewRow {
  id: string;
  path: string;
  /** Where a moved or renamed item was. */
  beforePath?: string;
  kind: ChangeKind;
  crumbs: string[];
  before?: unknown;
  after?: unknown;
}

export const previewChanges = (
  changes: readonly StructuredDiffChange[],
  moves: readonly WorkspaceMove[] = []
): PreviewRow[] => [
  ...moves.map((move) => ({
    id: `moved:${move.to}`,
    path: move.to,
    beforePath: move.from,
    ...moveChange(move),
  })),
  ...changes.map((change) => ({
    id: change.id,
    path: change.structurePath ?? change.path,
    kind: kinds[change.kind],
    crumbs: storedCrumbs(change),
    // Undefined says that the value is absent. Older comparisons keep only its text.
    before: change.values ? change.values.before : change.beforeValue || undefined,
    after: change.values ? change.values.after : change.afterValue || undefined,
  })),
];

/** What the new pull request would propose, by its real values. */
export function PullRequestChangePreview({
  changes,
  moves,
  before,
  after,
  repositoryPath,
}: {
  changes: readonly StructuredDiffChange[];
  /** Items that were moved or renamed. Their own edits are in `changes`. */
  moves?: readonly WorkspaceMove[];
  before: ApiCommit;
  after: ApiCommit;
  repositoryPath?: string;
}) {
  const [all, setAll] = useState(false);
  const [opened, setOpened] = useState<string>();
  const rows = previewChanges(changes, moves);
  if (!rows.length)
    return <p className={styles.previewEmpty}>No field changes between these revisions.</p>;
  const shown = all ? rows : rows.slice(0, page);
  return (
    <div className={styles.changes}>
      <ChangeTally rows={rows} />
      <ChangeRows label="Changes">
        {shown.map(({ id, path, beforePath, ...row }) => (
          <ChangeRow
            key={id}
            title={path}
            {...row}
            expanded={opened === id}
            toggleLabel={`Where ${row.crumbs.slice(-2).join(' › ')} comes from`}
            onToggle={() => setOpened(opened === id ? undefined : id)}
          >
            <VersionStory
              before={before}
              after={after}
              path={path}
              beforePath={beforePath}
              kind={row.kind === 'moved' || row.kind === 'renamed' ? 'edited' : row.kind}
              repositoryPath={repositoryPath}
            />
          </ChangeRow>
        ))}
      </ChangeRows>
      {rows.length > shown.length && (
        <button type="button" className={styles.backLink} onClick={() => setAll(true)}>
          Show all {rows.length} changes
        </button>
      )}
    </div>
  );
}
