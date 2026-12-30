import styles from './Ribbon.module.css';

export type RibbonTone = 'added' | 'edited' | 'removed' | 'own';

const most = 40;

/** One short piece for each change. With very many changes the pieces keep the proportions. */
export function Ribbon({ parts }: { parts: ReadonlyArray<{ tone?: RibbonTone; count: number }> }) {
  const total = parts.reduce((sum, { count }) => sum + count, 0);
  const scale = Math.min(1, most / total);
  return (
    <div className={styles.ribbon} aria-hidden="true">
      {parts.flatMap(({ tone, count }, part) =>
        Array.from({ length: count && Math.max(1, Math.round(count * scale)) }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: equal pieces have no other identity
          <span key={`${part}-${index}`} data-tone={tone ?? 'none'} />
        ))
      )}
    </div>
  );
}
