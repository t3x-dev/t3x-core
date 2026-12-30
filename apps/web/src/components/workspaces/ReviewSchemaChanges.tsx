import type { DraftBase } from '@/components/changes/DraftStory';
import type { SchemaFieldChange } from '@/domain/schemas/fieldWords';
import { ReviewChangeList } from './ReviewChangeList';
import styles from './WorkspaceReviewWorkbench.module.css';

/** The schema part of a review or a pull request, with the same rows as its content. */
export function ReviewSchemaChanges({
  rows,
  total,
  inside,
  limit,
  base,
  proposed,
}: {
  /** Leave this out where no exact definitions were saved. The total is still true. */
  rows?: readonly SchemaFieldChange[];
  total: number;
  /** Inside the row of another list, which already has a frame. */
  inside?: boolean;
  limit?: number;
  /** The version that these changes start from. */
  base?: DraftBase;
  /** The branch that already holds the changes. */
  proposed?: DraftBase;
}) {
  if (!total) return null;
  return (
    <section aria-label="Schema" className={styles.changedFields} data-inside={inside}>
      <h3>Schema</h3>
      {rows ? (
        <ReviewChangeList
          rules
          label="Schema changes"
          columns={false}
          changes={rows.slice(0, limit)}
          base={base && { ...base, aboutRule: true }}
          proposed={proposed && { ...proposed, aboutRule: true }}
        />
      ) : (
        <p className={styles.sourceCount}>
          {total} {total === 1 ? 'change' : 'changes'}. The exact rules were not saved with it.
        </p>
      )}
    </section>
  );
}
