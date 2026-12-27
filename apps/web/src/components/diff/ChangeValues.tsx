import styles from './CommittedChanges.module.css';

/** Undefined is absence. A literal null or empty string must still be shown. */
export function ChangeValues({
  before,
  after,
}: {
  before: string | undefined;
  after: string | undefined;
}) {
  return (
    <div className={styles.values}>
      <div data-side={before === undefined || before === after ? undefined : 'before'}>
        <b>Before</b>
        <pre>{before ?? 'Absent'}</pre>
      </div>
      <div data-side={after === undefined || before === after ? undefined : 'after'}>
        <b>After</b>
        <pre>{after ?? 'Absent'}</pre>
      </div>
    </div>
  );
}
