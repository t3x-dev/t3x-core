'use client';

import type { DesignVariant } from '@/store/settingsStore';
import styles from './DesignBackdrop.module.css';

export function DesignBackdrop({ design }: { design: DesignVariant }) {
  return (
    <div aria-hidden="true" className={styles.backdrop} data-backdrop={design}>
      {design === 'design2' && <div className={styles.grid} />}
    </div>
  );
}
