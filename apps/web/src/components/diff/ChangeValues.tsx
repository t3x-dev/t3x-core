import type { ReactNode } from 'react';
import styles from './CommittedChanges.module.css';

/** Undefined is absence. A literal null or empty string must still be shown. */
export function ChangeValues({
  before,
  after,
  beforeNote,
  afterNote,
  stacked = false,
}: {
  before: string | undefined;
  after: string | undefined;
  beforeNote?: ReactNode;
  afterNote?: ReactNode;
  stacked?: boolean;
}) {
  return (
    <div className={styles.values} data-stacked={stacked || undefined}>
      <div data-side={before === undefined || before === after ? undefined : 'before'}>
        <div>
          <b>Before</b>
          {beforeNote}
        </div>
        <pre>{before ?? 'Absent'}</pre>
      </div>
      <div data-side={after === undefined || before === after ? undefined : 'after'}>
        <div>
          <b>After</b>
          {afterNote}
        </div>
        <pre>{after ?? 'Absent'}</pre>
      </div>
    </div>
  );
}
